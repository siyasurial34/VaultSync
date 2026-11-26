/* An error that knows which HTTP status code to send (400, 401, 403, 404 ...).
   `fields` carries per-field messages for form validation; `code` is a machine-readable reason. */
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fields = extra.fields || null;
    this.code = extra.code || null;
  }
}
