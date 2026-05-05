import test from 'node:test'
import assert from 'node:assert/strict'
import { FreemiusApiError, InputError } from './errors.js'
import { FreemiusClient } from './freemius-client.js'

type FetchCall = {
  input: RequestInfo | URL
  init?: RequestInit
}

const createFetchStub = (responseFactory: (calls: FetchCall[]) => Response | Promise<Response>) => {
  const calls: FetchCall[] = []
  const fetchFn: typeof fetch = async (input, init) => {
    calls.push({ input, init })
    return responseFactory(calls)
  }

  return { calls, fetchFn }
}

test('listSites uses the default product id and query params', async () => {
  const fetchStub = createFetchStub(
    async () =>
      new Response(JSON.stringify({ installs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
  )

  const client = new FreemiusClient({
    bearerToken: 'token-1',
    defaultProductId: '123',
    fetchFn: fetchStub.fetchFn
  })

  await client.listSites({
    count: 10,
    offset: 5,
    search: 'example.com',
    isActive: true,
    planId: 8,
    fields: 'id,url'
  })

  assert.equal(
    String(fetchStub.calls[0]?.input),
    'https://api.freemius.com/v1/products/123/installs.json?count=10&offset=5&search=example.com&is_active=true&plan_id=8&fields=id%2Curl'
  )
  assert.equal(fetchStub.calls[0]?.init?.headers instanceof Headers, false)
  assert.deepEqual(fetchStub.calls[0]?.init?.headers, {
    Accept: 'application/json',
    Authorization: 'Bearer token-1'
  })
})

test('listSubscriptions honors a per-call product id override', async () => {
  const fetchStub = createFetchStub(
    async () =>
      new Response(JSON.stringify({ subscriptions: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
  )

  const client = new FreemiusClient({
    bearerToken: 'token-1',
    defaultProductId: '123',
    fetchFn: fetchStub.fetchFn
  })

  await client.listSubscriptions({
    productId: '456',
    filter: 'active',
    billingCycle: 1,
    gateway: 'stripe'
  })

  assert.equal(
    String(fetchStub.calls[0]?.input),
    'https://api.freemius.com/v1/products/456/subscriptions.json?filter=active&billing_cycle=1&gateway=stripe'
  )
})

test('listEventLogs uses the install events endpoint', async () => {
  const fetchStub = createFetchStub(
    async () =>
      new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
  )

  const client = new FreemiusClient({
    bearerToken: 'token-1',
    defaultProductId: '123',
    fetchFn: fetchStub.fetchFn
  })

  await client.listEventLogs({
    installId: 999,
    count: 25
  })

  assert.equal(
    String(fetchStub.calls[0]?.input),
    'https://api.freemius.com/v1/products/123/installs/999/events.json?count=25'
  )
})

test('requires either a default product id or per-call product id', () => {
  const client = new FreemiusClient({
    bearerToken: 'token-1',
    fetchFn: async () =>
      new Response(JSON.stringify({ installs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
  })

  assert.throws(
    () => client.listSites(),
    (error: unknown) =>
      error instanceof InputError &&
      error.message === 'product_id is required when FREEMIUS_PRODUCT_ID is not configured'
  )
})

test('rejects invalid count values with actionable errors', () => {
  const client = new FreemiusClient({
    bearerToken: 'token-1',
    defaultProductId: '123',
    fetchFn: async () =>
      new Response(JSON.stringify({ installs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
  })

  assert.throws(
    () => client.listSites({ count: 0 }),
    (error: unknown) =>
      error instanceof InputError &&
      error.message === 'count must be an integer between 1 and 50'
  )
})

test('surfaces Freemius API errors with status and message', async () => {
  const client = new FreemiusClient({
    bearerToken: 'token-1',
    defaultProductId: '123',
    fetchFn: async () =>
      new Response(JSON.stringify({ message: 'Unauthorized token' }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
  })

  await assert.rejects(
    () => client.listSubscriptions(),
    (error: unknown) =>
      error instanceof FreemiusApiError &&
      error.message === 'Freemius API request failed with status 401: Unauthorized token'
  )
})
