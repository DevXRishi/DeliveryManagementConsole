import {
  createStore,
  getStoreById,
  listStores,
} from "../services/storeService.js";
import {
  AppError,
  parseCoordinate,
  parsePositiveInt,
  parseRequiredString,
} from "../utils/validators.js";

export async function createStoreHandler(req, res) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new AppError(400, "Request body must be a JSON object");
  }

  const name = parseRequiredString(req.body.name, "name", 120);
  const address = parseRequiredString(req.body.address, "address", 500);
  const latitude = parseCoordinate(req.body.latitude, -90, 90, "latitude");
  const longitude = parseCoordinate(req.body.longitude, -180, 180, "longitude");

  const store = await createStore({ name, address, latitude, longitude });

  res.status(201).json({
    success: true,
    store,
  });
}

export async function listStoresHandler(req, res) {
  const stores = await listStores();

  res.status(200).json({
    success: true,
    stores,
  });
}

export async function getStoreByIdHandler(req, res) {
  const storeId = parsePositiveInt(req.params.id, "storeId");
  if (storeId > 2147483647) {
    throw new AppError(400, "storeId must be a valid 32-bit positive integer");
  }
  const store = await getStoreById(storeId);

  res.status(200).json({
    success: true,
    store,
  });
}
