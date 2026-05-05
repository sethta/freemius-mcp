export class InputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InputError'
  }
}

export class FreemiusApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FreemiusApiError'
  }
}
