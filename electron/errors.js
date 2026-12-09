"use strict";
// An AppError carries a code (for the program) and a plain-English message (for the user).

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const invalid = (message) => new AppError("INVALID", message);

module.exports = { AppError, invalid };
