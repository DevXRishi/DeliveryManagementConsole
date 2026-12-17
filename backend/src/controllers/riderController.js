import {
  getRiderById,
  listRiders,
  updateRiderAvailability,
} from "../services/riderService.js";
import {
  AppError,
  parseBoolean,
  parsePositiveInt,
} from "../utils/validators.js";

export async function listRidersHandler(req, res) {
  const riders = await listRiders();

  res.status(200).json({
    success: true,
    riders,
  });
}

export async function getRiderByIdHandler(req, res) {
  const riderId = parsePositiveInt(req.params.id, "riderId");
  const rider = await getRiderById(riderId);

  res.status(200).json({
    success: true,
    rider,
  });
}

export async function updateRiderAvailabilityHandler(req, res) {
  const riderId = parsePositiveInt(req.params.id, "riderId");

  if (
    req.user.role === "rider" &&
    (!req.user.riderId || riderId !== req.user.riderId)
  ) {
    throw new AppError(
      403,
      "Forbidden: riders can only update their own availability"
    );
  }

  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new AppError(400, "Request body must be a JSON object");
  }

  const isOnline = parseBoolean(req.body.isOnline, "isOnline");
  const rider = await updateRiderAvailability(riderId, isOnline);

  res.status(200).json({
    success: true,
    rider,
  });
}
