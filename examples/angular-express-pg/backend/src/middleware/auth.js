const jwt = require("jsonwebtoken");

exports.requireAuth = (req, res, next) => {
  try {
    req.user = jwt.verify((req.headers.authorization ?? "").replace("Bearer ", ""), process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Sign in first" });
  }
};
