class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code || 'INTERNAL_ERROR';
    this.details = details;
  }
}

function sendError(res, statusCode, code, message, details = null) {
  const body = {
    success: false,
    message: message || 'An unexpected error occurred.',
    code: code || 'INTERNAL_ERROR'
  };
  if (details) {
    body.details = details;
  }
  return res.status(statusCode).json(body);
}

function notFoundHandler(req, res) {
  return sendError(res, 404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${req.originalUrl} not found.`);
}

function createErrorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, _next) {
    if (res.headersSent) return;

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error('Request failed with server AppError', {
          requestId: req.requestId,
          code: err.code,
          message: err.message
        });
      }
      return sendError(res, err.statusCode, err.code, err.message, err.details);
    }

    if (err && err.type === 'entity.parse.failed') {
      return sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body.');
    }

    if (err && err.code === 'ER_DUP_ENTRY') {
      return sendError(res, 409, 'DUPLICATE_RECORD', 'A conflicting record already exists.');
    }

    if (err && err.code === 'ER_NO_REFERENCED_ROW_2') {
      return sendError(res, 400, 'INVALID_REFERENCE', 'Referenced entity does not exist.');
    }

    logger.error('Unhandled request error', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      errorName: err?.name,
      errorCode: err?.code,
      message: err?.message
    });

    return sendError(
      res,
      500,
      'INTERNAL_SERVER_ERROR',
      'An internal server error occurred. Please try again shortly.'
    );
  };
}

module.exports = {
  AppError,
  sendError,
  notFoundHandler,
  createErrorHandler
};
