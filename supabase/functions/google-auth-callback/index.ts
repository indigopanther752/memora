// Follow this setup guide to integrate the Deno language server with your editor:
// https://deno.land/manual/getting_started/setup_your_environment
// This enables autocomplete, go to definition, etc.

// Setup type definitions for built-in Supabase Runtime APIs

import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// INITIALIZE SUPABASE ADMIN CLIENT

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get(
  "SUPABASE_SERVICE_ROLE_KEY"
);

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Missing Supabase configuration");
}

const supabaseAdmin = createClient(
  supabaseUrl,
  serviceRoleKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

// ENCRYPTION KEY FUNCTION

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
      "TOKEN_ENCRYPTION_KEY must decode to 32 bytes"
    );
  }

  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );
}

// ENCRYPT GOOGLE TOKENS

async function encryptToken(
  token: string
): Promise<string> {

  const key = await getEncryptionKey();

  // Generate a unique 12-byte initialization vector
  const iv = crypto.getRandomValues(
    new Uint8Array(12)
  );

  // Encrypt the token using AES-GCM
  const encrypted = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    new TextEncoder().encode(token)
  );

  // Convert IV to Base64
  const ivString = btoa(
    String.fromCharCode(...iv)
  );

  // Convert encrypted token to Base64
  const encryptedString = btoa(
    String.fromCharCode(
      ...new Uint8Array(encrypted)
    )
  );

  // Store IV and encrypted token together
  return `${ivString}.${encryptedString}`;
}

// HASH OAUTH STATE

async function hashState(
  state: string
): Promise<string> {

  const data = new TextEncoder().encode(state);

  const hash = await crypto.subtle.digest(
    "SHA-256",
    data
  );

  return Array.from(new Uint8Array(hash))
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}

// MAIN GOOGLE CALLBACK HANDLER

Deno.serve(async (req) => {

  try {

    // Only accept GET requests
    if (req.method !== "GET") {
      return new Response("Method not allowed", {
        status: 405,
      });
    }

    // Read Google's callback parameters
    const url = new URL(req.url);

    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    const googleError = url.searchParams.get("error");

    // State is mandatory, including when the user
    // denies authorization
    if (!state) {
      return new Response("Missing OAuth state", {
        status: 400,
      });
    }

    // VALIDATE AND CONSUME OAUTH STATE

    const stateHash = await hashState(state);

    const { data: stateData, error: stateError } =
      await supabaseAdmin
        .from("google_oauth_states")
        .delete()
        .eq("state_hash", stateHash)
        .gt("expires_at", new Date().toISOString())
        .select("user_id")
        .maybeSingle();

    if (stateError || !stateData) {
      return new Response(
        "Invalid, expired, or already-used OAuth state",
        { status: 403 }
      );
    }

    // Retrieve the authenticated Supabase user ID
    const userId = stateData.user_id;

    // HANDLE GOOGLE AUTHORIZATION DENIAL

    const appUrl = Deno.env.get("APP_URL");

    if (!appUrl) {
      throw new Error("Missing APP_URL");
    }

    const returnUrl = new URL(appUrl);

    const isLocalDevelopment =
      returnUrl.hostname === "localhost" ||
      returnUrl.hostname === "127.0.0.1";

    if (
      returnUrl.protocol !== "https:" &&
      !isLocalDevelopment
    ) {
      throw new Error("APP_URL must use HTTPS");
    }

    if (googleError) {
      returnUrl.searchParams.set(
        "google_calendar",
        "denied"
      );

      return Response.redirect(returnUrl.toString(), 303);
    }

    if (!code) {
      return new Response(
        "Missing Google authorization code",
        { status: 400 }
      );
    }

    // READ GOOGLE OAUTH SECRETS

    const clientId = Deno.env.get(
      "GOOGLE_CLIENT_ID"
    );

    const clientSecret = Deno.env.get(
      "GOOGLE_CLIENT_SECRET"
    );

    const redirectUri = Deno.env.get(
      "GOOGLE_REDIRECT_URI"
    );

    if (!clientId || !clientSecret || !redirectUri) {
      throw new Error(
        "Google OAuth configuration is incomplete"
      );
    }

    // RETRIEVE EXISTING REFRESH TOKEN

    const {
      data: existingTokens,
      error: existingTokenError,
    } = await supabaseAdmin
      .from("google_calendar_tokens")
      .select("refresh_token")
      .eq("user_id", userId)
      .maybeSingle();

    if (existingTokenError) {
      throw new Error(
        "Could not retrieve existing Google tokens"
      );
    }

    // EXCHANGE GOOGLE AUTHORIZATION CODE

    const tokenResponse = await fetch(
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
          code: code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      }
    );

    const tokens = await tokenResponse.json();

    if (
      !tokenResponse.ok ||
      !tokens.access_token ||
      !tokens.expires_in
    ) {
      console.error(
        "Google authorization-code exchange failed",
        tokenResponse.status
      );

      return new Response(
        "Google token exchange failed. Please reconnect.",
        { status: 400 }
      );
    }

    // ENCRYPT ACCESS TOKEN

    const encryptedAccessToken = await encryptToken(
      tokens.access_token
    );

    // PRESERVE OR ENCRYPT REFRESH TOKEN

    let encryptedRefreshToken =
      existingTokens?.refresh_token ?? null;

    // Google may not return a new refresh token
    // during subsequent authorization attempts

    if (tokens.refresh_token) {
      encryptedRefreshToken = await encryptToken(
        tokens.refresh_token
      );
    }

    if (!encryptedRefreshToken) {
      throw new Error(
        "No Google refresh token is available. " +
        "Please reconnect your Google account."
      );
    }

    // CALCULATE TOKEN EXPIRATION

    const expiresAt = new Date(
      Date.now() + Number(tokens.expires_in) * 1000
    ).toISOString();

    // SAVE ENCRYPTED TOKENS TO SUPABASE

    const {
      error: saveError,
    } = await supabaseAdmin
      .from("google_calendar_tokens")
      .upsert(
        {
          user_id: userId,
          access_token: encryptedAccessToken,
          refresh_token: encryptedRefreshToken,
          expires_at: expiresAt,
        },
        {
          onConflict: "user_id",
        }
      );

    if (saveError) {
      console.error("Google token storage failed");

      throw new Error(
        "Could not save Google Calendar tokens"
      );
    }

    // REDIRECT USER BACK TO YOUR WEBSITE

    returnUrl.searchParams.set(
      "google_calendar",
      "connected"
    );

    return Response.redirect(
      returnUrl.toString(),
      303
    );

  } catch (error) {

    // Never log Google tokens, encryption keys,
    // authorization codes, or complete callback URLs.

    console.error(
      "Google callback error:",
      error instanceof Error
        ? error.message
        : "Unknown error"
    );

    return new Response(
      "Google Calendar connection failed. Please try again.",
      { status: 500 }
    );
  }
});


/* To invoke locally:

  1. Run `supabase start` (see: https://supabase.com/docs/reference/cli/supabase-start)
  2. Make an HTTP request:

  curl -i --location --request POST 'http://127.0.0.1:54321/functions/v1/google-auth-callback' \
    --header 'apiKey: sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' \
    --data '{"name":"Functions"}'

*/
