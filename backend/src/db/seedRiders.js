import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { parseEmail, parsePassword } from "../utils/validators.js";

const EXPECTED_LOCAL_DB = "delivery_management_db";
const BCRYPT_SALT_ROUNDS = 10;
const LEGACY_BENGALURU_LAT = 12.9716;
const LEGACY_BENGALURU_LNG = 77.5946;

const EXTRA_NAGPUR_RIDERS = [
  {
    name: "Aarav Deshmukh",
    email: "rider2@delivery.local",
    latitude: 21.1412,
    longitude: 79.0789,
    isOnline: true,
  },
  {
    name: "Sneha Kulkarni",
    email: "rider3@delivery.local",
    latitude: 21.1588,
    longitude: 79.0804,
    isOnline: true,
  },
  {
    name: "Rohan Meshram",
    email: "rider4@delivery.local",
    latitude: 21.0955,
    longitude: 79.0641,
    isOnline: true,
  },
  {
    name: "Priya Wankhede",
    email: "rider5@delivery.local",
    latitude: 21.1174,
    longitude: 79.0598,
    isOnline: true,
  },
  {
    name: "Vikram Joshi",
    email: "rider6@delivery.local",
    latitude: 21.1532,
    longitude: 79.0715,
    isOnline: true,
  },
  {
    name: "Neha Gadkari",
    email: "rider7@delivery.local",
    latitude: 21.1328,
    longitude: 79.0819,
    isOnline: true,
  },
  {
    name: "Kunal Bawankar",
    email: "rider8@delivery.local",
    latitude: 21.1264,
    longitude: 79.0638,
    isOnline: true,
  },
  {
    name: "Pooja Nagrale",
    email: "rider9@delivery.local",
    latitude: 21.1775,
    longitude: 79.0912,
    isOnline: false,
  },
  {
    name: "Aditya Bhoyar",
    email: "rider10@delivery.local",
    latitude: 21.1121,
    longitude: 79.0462,
    isOnline: false,
  },
];

function buildRiderDataset() {
  const missing = ["SEED_RIDER_EMAIL", "SEED_RIDER_PASSWORD"].filter(
    (key) => !process.env[key] || !process.env[key].trim()
  );

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}`
    );
  }

  const primaryEmail = parseEmail(
    process.env.SEED_RIDER_EMAIL,
    "SEED_RIDER_EMAIL"
  );
  const primaryPassword = parsePassword(
    process.env.SEED_RIDER_PASSWORD,
    "SEED_RIDER_PASSWORD"
  );

  const demoRiderPassword = process.env.SEED_DEMO_RIDER_PASSWORD?.trim()
    ? parsePassword(
        process.env.SEED_DEMO_RIDER_PASSWORD,
        "SEED_DEMO_RIDER_PASSWORD"
      )
    : primaryPassword;

  const riders = [
    {
      name: "Demo Rider",
      email: primaryEmail,
      password: primaryPassword,
      latitude: 21.1465,
      longitude: 79.0865,
      isOnline: true,
      relocateLegacyPlaceholder: true,
    },
    ...EXTRA_NAGPUR_RIDERS.map((rider) => ({
      ...rider,
      password: demoRiderPassword,
      relocateLegacyPlaceholder: false,
    })),
  ];

  const uniqueEmails = new Set(riders.map((rider) => rider.email));
  if (uniqueEmails.size !== riders.length) {
    throw new Error(
      "SEED_RIDER_EMAIL must not duplicate one of the extra demo rider emails"
    );
  }

  return riders;
}

function assertValidRiderAccount(user, email) {
  if (user.role !== "rider") {
    throw new Error(
      `Existing user ${email} has role "${user.role}", expected "rider"`
    );
  }
  if (!user.is_active) {
    throw new Error(`Existing rider user ${email} is inactive`);
  }
}

async function ensureRiderUser(client, { name, email, password }) {
  const existing = await client.query(
    "SELECT id, role, is_active FROM users WHERE LOWER(email) = $1",
    [email]
  );

  if (existing.rows.length > 0) {
    const user = existing.rows[0];
    assertValidRiderAccount(user, email);
    return { id: user.id, created: false };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  const inserted = await client.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'rider', TRUE)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [name, email, passwordHash]
  );

  if (inserted.rows.length > 0) {
    return { id: inserted.rows[0].id, created: true };
  }

  const fallback = await client.query(
    "SELECT id, role, is_active FROM users WHERE LOWER(email) = $1",
    [email]
  );
  assertValidRiderAccount(fallback.rows[0], email);
  return { id: fallback.rows[0].id, created: false };
}

async function ensureRiderProfile(
  client,
  userId,
  { latitude, longitude, isOnline, relocateLegacyPlaceholder }
) {
  const inserted = await client.query(
    `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO NOTHING
     RETURNING id`,
    [userId, latitude, longitude, isOnline]
  );

  if (inserted.rows.length > 0) {
    return { id: inserted.rows[0].id, created: true, relocated: false };
  }

  let relocated = false;
  if (relocateLegacyPlaceholder) {
    const relocateResult = await client.query(
      `UPDATE riders
       SET current_latitude = $1,
           current_longitude = $2,
           updated_at = NOW()
       WHERE user_id = $3
         AND current_latitude = $4
         AND current_longitude = $5
       RETURNING id`,
      [
        latitude,
        longitude,
        userId,
        LEGACY_BENGALURU_LAT,
        LEGACY_BENGALURU_LNG,
      ]
    );
    relocated = relocateResult.rows.length > 0;
  }

  const existing = await client.query(
    "SELECT id FROM riders WHERE user_id = $1",
    [userId]
  );
  return { id: existing.rows[0].id, created: false, relocated };
}

async function seedRiders() {
  let client;

  try {
    const riderDataset = buildRiderDataset();
    client = await pool.connect();

    const dbCheck = await client.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    if (
      process.env.NODE_ENV !== "production" &&
      connectedDb !== EXPECTED_LOCAL_DB
    ) {
      throw new Error(
        `Refusing to seed riders on unexpected database "${connectedDb}". Expected "${EXPECTED_LOCAL_DB}".`
      );
    }

    await client.query("BEGIN");

    let accountsCreated = 0;
    let accountsExisting = 0;
    let profilesCreated = 0;
    let profilesExisting = 0;
    let relocatedCount = 0;

    for (const rider of riderDataset) {
      const userResult = await ensureRiderUser(client, rider);
      const profileResult = await ensureRiderProfile(
        client,
        userResult.id,
        rider
      );

      if (userResult.created) {
        accountsCreated += 1;
      } else {
        accountsExisting += 1;
      }

      if (profileResult.created) {
        profilesCreated += 1;
      } else {
        profilesExisting += 1;
      }

      if (profileResult.relocated) {
        relocatedCount += 1;
      }

      console.log(
        `Rider ${rider.email} (riderId=${profileResult.id}, isOnline=${rider.isOnline}): account ${userResult.created ? "created" : "existing"}, profile ${profileResult.created ? "created" : profileResult.relocated ? "existing (relocated placeholder to Nagpur)" : "existing"}`
      );
    }

    await client.query("COMMIT");

    console.log(
      `Summary on ${connectedDb}: accounts created=${accountsCreated}, existing=${accountsExisting}; profiles created=${profilesCreated}, existing=${profilesExisting}, placeholder_relocated=${relocatedCount}`
    );
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    console.error(
      "Demo rider seeding failed:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

seedRiders();
