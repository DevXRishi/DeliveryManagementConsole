import { getVerifiedUserById, loginUser } from "../services/authService.js";
import { AppError, parseEmail, parsePassword } from "../utils/validators.js";

export async function login(req, res) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new AppError(400, "Request body must be a JSON object");
  }

  const email = parseEmail(req.body.email);
  const password = parsePassword(req.body.password);

  const result = await loginUser(email, password);

  res.status(200).json({
    success: true,
    ...result,
  });
}

export async function getCurrentUser(req, res) {
  const user = await getVerifiedUserById(req.user.id, { includeLocation: true });

  res.status(200).json({
    success: true,
    user,
  });
}
