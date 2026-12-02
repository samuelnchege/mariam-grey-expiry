'use strict';
/** Errors whose message is safe and meaningful to show to pharmacy staff. */
class AppError extends Error {
  constructor(code, message, fields) {
    super(message);
    this.code = code;
    this.fields = fields || null;
    this.isAppError = true;
  }
}
module.exports = { AppError };
