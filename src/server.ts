import dotenv from 'dotenv'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { InputError } from './errors.js'
import { FreemiusClient } from './freemius-client.js'

dotenv.config()

const server = new McpServer({
  name: 'freemius-mcp',
  version: '0.1.0'
})

const freemius = new FreemiusClient()

const toStructuredContent = (payload: unknown): Record<string, unknown> => {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    return payload as Record<string, unknown>
  }

  return { data: payload }
}

const createToolResult = (payload: unknown) => ({
  content: [
    {
      type: 'text' as const,
      text: JSON.stringify(payload, null, 2)
    }
  ],
  structuredContent: toStructuredContent(payload)
})

const handleToolError = (error: unknown): never => {
  if (error instanceof InputError) {
    throw new Error(`Invalid input: ${error.message}`)
  }

  if (error instanceof Error) {
    throw error
  }

  throw new Error('Unknown server error')
}

server.registerTool(
  'list_sites',
  {
    title: 'List Freemius Sites',
    description:
      'List Freemius installs for a product. Use product_id per call to reuse one server across multiple Freemius products.',
    inputSchema: {
      product_id: z.string().trim().min(1).optional(),
      count: z.number().int().min(1).max(50).optional(),
      offset: z.number().int().min(0).optional(),
      search: z.string().trim().min(1).optional(),
      is_active: z.boolean().optional(),
      plan_id: z.number().int().positive().optional(),
      fields: z.string().trim().min(1).optional()
    }
  },
  async input => {
    try {
      return createToolResult(
        await freemius.listSites({
          productId: input.product_id,
          count: input.count,
          offset: input.offset,
          search: input.search,
          isActive: input.is_active,
          planId: input.plan_id,
          fields: input.fields
        })
      )
    } catch (error) {
      return handleToolError(error)
    }
  }
)

server.registerTool(
  'list_subscriptions',
  {
    title: 'List Freemius Subscriptions',
    description:
      'List Freemius subscriptions for a product, with optional filters and optional product_id override.',
    inputSchema: {
      product_id: z.string().trim().min(1).optional(),
      count: z.number().int().min(1).max(50).optional(),
      offset: z.number().int().min(0).optional(),
      search: z.string().trim().min(1).optional(),
      filter: z.enum(['all', 'active', 'cancelled']).optional(),
      billing_cycle: z.union([z.literal(0), z.literal(1), z.literal(12)]).optional(),
      gateway: z.enum(['paypal', 'stripe']).optional(),
      plan_id: z.number().int().positive().optional(),
      fields: z.string().trim().min(1).optional()
    }
  },
  async input => {
    try {
      return createToolResult(
        await freemius.listSubscriptions({
          productId: input.product_id,
          count: input.count,
          offset: input.offset,
          search: input.search,
          filter: input.filter,
          billingCycle: input.billing_cycle,
          gateway: input.gateway,
          planId: input.plan_id,
          fields: input.fields
        })
      )
    } catch (error) {
      return handleToolError(error)
    }
  }
)

const eventLogInputSchema = z
  .object({
    product_id: z.string().trim().min(1).optional(),
    install_id: z.number().int().positive().optional(),
    user_id: z.number().int().positive().optional(),
    count: z.number().int().min(1).max(50).optional(),
    offset: z.number().int().min(0).optional(),
    fields: z.string().trim().min(1).optional()
  })
  .refine(input => Boolean(input.install_id) !== Boolean(input.user_id), {
    message: 'Provide exactly one of install_id or user_id'
  })

server.registerTool(
  'list_event_logs',
  {
    title: 'List Freemius Event Logs',
    description:
      'List Freemius event logs for either an install or a user. Provide exactly one of install_id or user_id.',
    inputSchema: eventLogInputSchema.shape
  },
  async input => {
    try {
      const parsed = eventLogInputSchema.parse(input)
      const payload = parsed.install_id
        ? await freemius.listEventLogs({
            productId: parsed.product_id,
            installId: parsed.install_id,
            count: parsed.count,
            offset: parsed.offset,
            fields: parsed.fields
          })
        : await freemius.listEventLogs({
            productId: parsed.product_id,
            userId: parsed.user_id as number,
            count: parsed.count,
            offset: parsed.offset,
            fields: parsed.fields
          })

      return createToolResult(payload)
    } catch (error) {
      return handleToolError(error)
    }
  }
)

const start = async (): Promise<void> => {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

start().catch(error => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Failed to start freemius-mcp: ${message}`)
  process.exit(1)
})
