import { FreemiusApiError, InputError } from './errors.js'

const DEFAULT_API_BASE = 'https://api.freemius.com/v1'
const MAX_COUNT = 50

type Primitive = string | number | boolean
type QueryParams = Record<string, Primitive | undefined>
type FetchLike = typeof fetch

export type ListSitesParams = {
  productId?: string
  count?: number
  offset?: number
  search?: string
  isActive?: boolean
  planId?: number
  fields?: string
}

export type ListSubscriptionsParams = {
  productId?: string
  count?: number
  offset?: number
  search?: string
  filter?: 'all' | 'active' | 'cancelled'
  billingCycle?: 0 | 1 | 12
  gateway?: 'paypal' | 'stripe'
  planId?: number
  fields?: string
}

type EventLogScope =
  | { installId: number; userId?: never }
  | { installId?: never; userId: number }

export type ListEventLogsParams = EventLogScope & {
  productId?: string
  count?: number
  offset?: number
  fields?: string
}

export type FreemiusClientOptions = {
  bearerToken?: string
  defaultProductId?: string
  apiBase?: string
  fetchFn?: FetchLike
}

const normalizeCount = (count?: number): number | undefined => {
  if (count === undefined) {
    return undefined
  }

  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new InputError(`count must be an integer between 1 and ${MAX_COUNT}`)
  }

  return count
}

const normalizeOffset = (offset?: number): number | undefined => {
  if (offset === undefined) {
    return undefined
  }

  if (!Number.isInteger(offset) || offset < 0) {
    throw new InputError('offset must be an integer greater than or equal to 0')
  }

  return offset
}

const normalizePositiveId = (name: string, value: number): number => {
  if (!Number.isInteger(value) || value < 1) {
    throw new InputError(`${name} must be a positive integer`)
  }

  return value
}

const trimToUndefined = (value?: string): string | undefined => {
  if (value === undefined) {
    return undefined
  }

  const trimmed = value.trim()

  if (!trimmed) {
    throw new InputError('string filters must not be empty')
  }

  return trimmed
}

const buildQueryString = (params: QueryParams): string => {
  const searchParams = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      searchParams.set(key, String(value))
    }
  }

  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

export class FreemiusClient {
  private readonly apiBase: string
  private readonly bearerToken: string
  private readonly defaultProductId?: string
  private readonly fetchFn: FetchLike

  constructor(options: FreemiusClientOptions = {}) {
    this.apiBase = (options.apiBase || process.env.FREEMIUS_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '')
    this.bearerToken = options.bearerToken || process.env.FREEMIUS_BEARER_TOKEN || ''
    this.defaultProductId = options.defaultProductId || process.env.FREEMIUS_PRODUCT_ID
    this.fetchFn = options.fetchFn || fetch

    if (!this.bearerToken) {
      throw new InputError('Missing required environment variable FREEMIUS_BEARER_TOKEN')
    }
  }

  listSites(params: ListSitesParams = {}): Promise<unknown> {
    return this.getCollection(
      `/products/${this.resolveProductId(params.productId)}/installs.json`,
      {
        count: normalizeCount(params.count),
        offset: normalizeOffset(params.offset),
        search: trimToUndefined(params.search),
        is_active: params.isActive,
        plan_id: params.planId === undefined ? undefined : normalizePositiveId('plan_id', params.planId),
        fields: trimToUndefined(params.fields)
      }
    )
  }

  listSubscriptions(params: ListSubscriptionsParams = {}): Promise<unknown> {
    return this.getCollection(
      `/products/${this.resolveProductId(params.productId)}/subscriptions.json`,
      {
        count: normalizeCount(params.count),
        offset: normalizeOffset(params.offset),
        search: trimToUndefined(params.search),
        filter: params.filter,
        billing_cycle: params.billingCycle,
        gateway: params.gateway,
        plan_id: params.planId === undefined ? undefined : normalizePositiveId('plan_id', params.planId),
        fields: trimToUndefined(params.fields)
      }
    )
  }

  listEventLogs(params: ListEventLogsParams): Promise<unknown> {
    const count = normalizeCount(params.count)
    const offset = normalizeOffset(params.offset)
    const fields = trimToUndefined(params.fields)
    const productId = this.resolveProductId(params.productId)

    if (params.installId !== undefined) {
      return this.getCollection(
        `/products/${productId}/installs/${normalizePositiveId('install_id', params.installId)}/events.json`,
        { count, offset, fields }
      )
    }

    if (params.userId !== undefined) {
      return this.getCollection(
        `/products/${productId}/users/${normalizePositiveId('user_id', params.userId)}/events.json`,
        { count, offset, fields }
      )
    }

    throw new InputError('Provide exactly one of install_id or user_id')
  }

  private resolveProductId(productId?: string): string {
    const resolved = trimToUndefined(productId) || this.defaultProductId

    if (!resolved) {
      throw new InputError(
        'product_id is required when FREEMIUS_PRODUCT_ID is not configured'
      )
    }

    return resolved
  }

  private async getCollection(path: string, params: QueryParams): Promise<unknown> {
    const url = `${this.apiBase}${path}${buildQueryString(params)}`

    let response: Response

    try {
      response = await this.fetchFn(url, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${this.bearerToken}`
        }
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown network error'
      throw new FreemiusApiError(`Freemius request failed before receiving a response: ${message}`)
    }

    const rawBody = await response.text()
    const parsedBody = this.parseResponseBody(rawBody)

    if (!response.ok) {
      const detail = this.extractErrorDetail(parsedBody, rawBody)
      throw new FreemiusApiError(
        `Freemius API request failed with status ${response.status}${detail ? `: ${detail}` : ''}`
      )
    }

    return parsedBody
  }

  private parseResponseBody(body: string): unknown {
    if (!body) {
      return {}
    }

    try {
      return JSON.parse(body)
    } catch {
      return body
    }
  }

  private extractErrorDetail(parsedBody: unknown, rawBody: string): string {
    if (typeof parsedBody === 'string') {
      return parsedBody.trim()
    }

    if (parsedBody && typeof parsedBody === 'object') {
      const maybeMessage = Reflect.get(parsedBody, 'message')
      if (typeof maybeMessage === 'string' && maybeMessage.trim()) {
        return maybeMessage.trim()
      }

      const maybeError = Reflect.get(parsedBody, 'error')
      if (typeof maybeError === 'string' && maybeError.trim()) {
        return maybeError.trim()
      }
    }

    return rawBody.trim()
  }
}
