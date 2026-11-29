import "server-only"

import { neon } from "@neondatabase/serverless"
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http"
import * as schema from "./schema"

export type Database = NeonHttpDatabase<typeof schema>

let database: Database | undefined
let consumerKeyAdminDb: Database | undefined

export function getDb(): Database {
  if (!database) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for database access")
    }
    database = createDb(connectionString, "Invalid DATABASE_URL configuration")
  }
  return database
}

// Only the authenticated credential management actions use this connection.
export function getConsumerKeyAdminDb(): Database {
  if (!consumerKeyAdminDb) {
    const message = "Invalid consumer key administration database configuration"
    try {
      const connectionString = process.env.CONSUMER_KEY_ADMIN_DATABASE_URL ?? ""
      const admin = new URL(connectionString)
      const runtime = new URL(process.env.DATABASE_URL ?? "")
      const endpoint = (url: URL) => url.hostname.replace(/-pooler(?=\.)/, "")
      if (!["postgres:", "postgresql:"].includes(admin.protocol) ||
          endpoint(admin) !== endpoint(runtime) ||
          (admin.port || "5432") !== (runtime.port || "5432") ||
          !admin.pathname || decodeURIComponent(admin.pathname) !== decodeURIComponent(runtime.pathname) ||
          !admin.username || decodeURIComponent(admin.username) === decodeURIComponent(runtime.username)) {
        throw new Error(message)
      }
      consumerKeyAdminDb = createDb(connectionString, message)
    } catch {
      // Do not attach raw URL parser or driver errors; they may contain secrets.
      throw new Error(message)
    }
  }
  return consumerKeyAdminDb
}

function createDb(connectionString: string, message: string): Database {
  // Keep driver configuration errors from echoing a URL into server logs.
  try {
    return drizzle(neon(connectionString), { schema })
  } catch {
    throw new Error(message)
  }
}
