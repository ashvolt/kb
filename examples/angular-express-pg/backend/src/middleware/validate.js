const { validationResult } = require("express-validator");

/** Runs a Zod schema on the body; 400 with the first message when it fails. */
exports.validate = (schema) => (req, res, next) => {
  const r = schema.safeParse(req.body);
  if (!r.success) return res.status(400).json({ error: r.error.issues[0].message });
  next();
};

/** Sends express-validator errors as 400. */
exports.checked = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  next();
};
