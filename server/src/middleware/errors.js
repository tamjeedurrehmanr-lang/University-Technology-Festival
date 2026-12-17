export function notFound(req, res) {
  res.status(404).json({ message: 'API route not found.' });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const providedStatus = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : null;
  const status = providedStatus || (['ZodError', 'ValidationError', 'CastError'].includes(error.name) ? 400 :
    error.code === 11000 ? 409 : 500);
  if (status >= 500) {
    console.error('Unhandled API error.', {
      status,
      errorName: error?.name || 'Error'
    });
  }
  const message = error.code === 11000
    ? 'That email or event code is already in use.'
    : error.name === 'ZodError'
      ? error.issues.map((issue) => issue.message).join(' ')
      : status >= 500
        ? 'An unexpected server error occurred.'
        : error.message || 'The request could not be completed.';
  res.status(status).json({ message });
}
