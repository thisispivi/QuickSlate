export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    public tag?: string,
  ) {
    super(code);
  }
}
