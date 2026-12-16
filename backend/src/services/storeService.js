import pool from "../config/db.js";
import { AppError } from "../utils/validators.js";

function toStoreDto(row) {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    createdAt: row.created_at,
  };
}

export async function createStore({ name, address, latitude, longitude }) {
  const result = await pool.query(
    `INSERT INTO stores (name, address, latitude, longitude)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, address, latitude, longitude, created_at`,
    [name, address, latitude, longitude]
  );

  return toStoreDto(result.rows[0]);
}

export async function listStores() {
  const result = await pool.query(
    `SELECT id, name, address, latitude, longitude, created_at
     FROM stores
     ORDER BY id ASC`
  );

  return result.rows.map(toStoreDto);
}

export async function getStoreById(storeId) {
  const result = await pool.query(
    `SELECT id, name, address, latitude, longitude, created_at
     FROM stores
     WHERE id = $1`,
    [storeId]
  );

  if (result.rows.length === 0) {
    throw new AppError(404, "Store not found");
  }

  return toStoreDto(result.rows[0]);
}
