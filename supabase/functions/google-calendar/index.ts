// Follow this setup guide to integrate the Deno language server with your editor:
// https://deno.land/manual/getting_started/setup_your_environment
// This enables autocomplete, go to definition, etc.

// Setup type definitions for built-in Supabase Runtime APIs


import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// INITIALIZE SUPABASE ADMIN CLIENT

const supabaseAdmin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

// GET ENCRYPTION KEY

async function getEncryptionKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("TOKEN_ENCRYPTION_KEY");

  if (!secret) {
    throw new Error("Missing TOKEN_ENCRYPTION_KEY");
  }

  const rawKey = Uint8Array.from(
    atob(secret),
    (char) => char.charCodeAt(0)
  );

  if (rawKey.length !== 32) {
    throw new Error(
      "Encryption key must decode to 32 bytes"
    );
  }

  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM" },
    false,
    ["decrypt", "encrypt"]
  );
}

// DECRYPT GOOGLE TOKENS

async function decryptToken(
  encryptedToken: string
): Promise<string> {

  const key = await getEncryptionKey();

  const parts = encryptedToken.split(".");

  if (parts.length !== 2) {
    throw new Error("Invalid encrypted token format");
  }

  const [ivString, encryptedString] = parts;

  const iv = Uint8Array.from(
    atob(ivString),
    (char) => char.charCodeAt(0)
  );

  if (iv.length !== 12) {
    throw new Error("Invalid encryption IV");
  }

  const encryptedData = Uint8Array.from(
    atob(encryptedString),
    (char) => char.charCodeAt(0)
  );

  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    encryptedData
  );

  return new TextDecoder().decode(decrypted);
}

// ENCRYPT REFRESHED TOKENS

async function encryptToken(
  token: string
): Promise<string> {

  const key = await getEncryptionKey();

  const iv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  const encrypted = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    new TextEncoder().encode(token)
  );

  const ivString = btoa(
    String.fromCharCode(...iv)
  );

  const encryptedString = btoa(
    String.fromCharCode(
      ...new Uint8Array(encrypted)
    )
  );

  return `${ivString}.${encryptedString}`;
}

// GET VALID GOOGLE ACCESS TOKEN

async function getValidAccessToken(
  userId: string
): Promise<string> {

  const {
    data: tokenData,
    error: tokenError,
  } = await supabaseAdmin
    .from("google_calendar_tokens")
    .select(
      "access_token, refresh_token, expires_at"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (tokenError) {
    throw new Error("Could not retrieve Google tokens");
  }

  if (!tokenData) {
    throw new Error("Google Calendar is not connected");
  }

  if (
    !tokenData.access_token ||
    !tokenData.refresh_token
  ) {
    throw new Error("Google tokens are incomplete");
  }

  // Check token expiration
  const expiresAt = new Date(
    tokenData.expires_at
  ).getTime();

  // Refresh 60 seconds before expiration
  if (
    Number.isFinite(expiresAt) &&
    expiresAt > Date.now() + 60 * 1000
  ) {
    return await decryptToken(tokenData.access_token);
  }

  // REFRESH EXPIRED ACCESS TOKEN

  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get(
    "GOOGLE_CLIENT_SECRET"
  );

  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth secrets are missing");
  }

  const refreshToken = await decryptToken(
    tokenData.refresh_token
  );

  const refreshResponse = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    }
  );

  const refreshedTokens = await refreshResponse.json();

  if (
    !refreshResponse.ok ||
    !refreshedTokens.access_token ||
    !refreshedTokens.expires_in
  ) {
    console.error(
      "Google token refresh failed",
      refreshResponse.status
    );

    throw new Error(
      "Google authorization expired. Please reconnect."
    );
  }

  // Encrypt the new access token
  const encryptedAccessToken = await encryptToken(
    refreshedTokens.access_token
  );

  const newExpiresAt = new Date(
    Date.now() +
    Number(refreshedTokens.expires_in) * 1000
  ).toISOString();

  // Update Supabase
  const {
    error: updateError,
  } = await supabaseAdmin
    .from("google_calendar_tokens")
    .update({
      access_token: encryptedAccessToken,
      expires_at: newExpiresAt,
    })
    .eq("user_id", userId);

  if (updateError) {
    throw new Error(
      "Could not update refreshed Google token"
    );
  }

  return refreshedTokens.access_token;
}

// MAIN GOOGLE CALENDAR FUNCTION

export default {
  fetch: withSupabase(
    { auth: "user" },
    async (req, ctx) => {

      try {

        // Only allow GET requests
        if (req.method !== "GET") {
          return new Response(
            "Method not allowed",
            { status: 405 }
          );
        }

        // AUTHENTICATE SUPABASE USER

        const {
          data: { user },
          error: authError,
        } = await ctx.supabase.auth.getUser();

        
        if (authError || !user) {

          console.error("Supabase authentication failed:", {
          errorName: authError?.name,
          errorMessage: authError?.message,
          errorStatus: authError?.status,
          userFound: !!user,
        });

        return Response.json(
          { error: "Unauthorized" },
          { status: 401 }
        );
      }


        // GET VALID ACCESS TOKEN

        const accessToken = await getValidAccessToken(
          user.id
        );

        // GET CALENDAR DATE FILTERS

        const requestUrl = new URL(req.url);

        const timeMin =
          requestUrl.searchParams.get("timeMin") ??
          new Date().toISOString();

        const timeMax =
          requestUrl.searchParams.get("timeMax");

        if (
          !Number.isFinite(Date.parse(timeMin)) ||
          (
            timeMax &&
            !Number.isFinite(Date.parse(timeMax))
          )
        ) {
          return Response.json(
            { error: "Invalid date filter" },
            { status: 400 }
          );
        }

        if (
          timeMax &&
          Date.parse(timeMax) <= Date.parse(timeMin)
        ) {
          return Response.json(
            { error: "timeMax must be after timeMin" },
            { status: 400 }
          );
        }

        // REQUEST GOOGLE CALENDAR EVENTS

        const calendarParams = new URLSearchParams({
          timeMin,
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "250",
        });

        if (timeMax) {
          calendarParams.set("timeMax", timeMax);
        }

        const calendarResponse = await fetch(
          "https://www.googleapis.com/calendar/v3/calendars/primary/events?" +
          calendarParams.toString(),
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        );

        const calendarData = await calendarResponse.json();

        if (!calendarResponse.ok) {
          console.error(
            "Google Calendar request failed",
            calendarResponse.status
          );

          if (calendarResponse.status === 401) {
            return Response.json(
              {
                error: "Google authorization is invalid",
                reconnectRequired: true,
              },
              { status: 401 }
            );
          }

          return Response.json(
            {
              error: "Could not retrieve calendar events",
            },
            { status: 502 }
          );
        }

        // RETURN EVENTS TO FRONTEND

        return Response.json({
          success: true,
          events: calendarData.items ?? [],
          nextPageToken:
            calendarData.nextPageToken ?? null,
          calendar:
            calendarData.summary ?? "Primary Calendar",
          timeZone:
            calendarData.timeZone ?? "UTC",
        });

      } catch (error) {

        console.error(
          "Google Calendar error:",
          error instanceof Error
            ? error.message
            : "Unknown error"
        );

        return Response.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Could not retrieve Google Calendar",
          },
          { status: 500 }
        );
      }
    }
  ),
};


/* To invoke locally:

  1. Run `supabase start` (see: https://supabase.com/docs/reference/cli/supabase-start)
  2. Make an HTTP request:

  curl -i --location --request POST 'http://127.0.0.1:54321/functions/v1/google-calendar' \
    --header 'apiKey: sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' \
    --data '{"name":"Functions"}'

*/
