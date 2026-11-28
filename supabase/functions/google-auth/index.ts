// Follow this setup guide to integrate the Deno language server with your editor:
// https://deno.land/manual/getting_started/setup_your_environment
// This enables autocomplete, go to definition, etc.

// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseAdmin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

function generateState(): string {
  const randomBytes = crypto.getRandomValues(
    new Uint8Array(32)
  );

  return Array.from(randomBytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hashState(state: string): Promise<string> {
  const data = new TextEncoder().encode(state);

  const hash = await crypto.subtle.digest(
    "SHA-256",
    data
  );

  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}


export default {
  fetch: withSupabase(
    { auth: ["publishable"] },
    async (req, ctx) => {

      // Only allow POST requests
      if (req.method !== "POST") {
        return new Response("Method not allowed", {
          status: 405,
        });
      }

      // Authenticate the Supabase user
      const {
        data: { user },
        error: authError,
      } = await ctx.supabase.auth.getUser();

      if (authError || !user) {
        return new Response("Unauthorized", {
          status: 401,
        });
      }

      // Generate random OAuth state
      const state = generateState();

      // Hash the state
      const stateHash = await hashState(state);

      // Store hashed state in Supabase
      const { error: insertError } = await supabaseAdmin
        .from("google_oauth_states")
        .insert({
          state_hash: stateHash,
          user_id: user.id,
          expires_at: new Date(
            Date.now() + 10 * 60 * 1000
          ).toISOString(),
        });

      if (insertError) {
        console.error("OAuth state storage failed");

        return new Response(
          "Could not initialize Google authentication",
          { status: 500 }
        );
      }

      // Get Google OAuth configuration
      const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
      const supabaseUrl = Deno.env.get("SUPABASE_URL");

      if (!clientId || !supabaseUrl) {
        return new Response(
          "OAuth configuration is missing",
          { status: 500 }
        );
      }

      // Construct callback URL
      const redirectUri =
        Deno.env.get("GOOGLE_REDIRECT_URI")!;

      // Generate Google authorization URL
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope:
          "https://www.googleapis.com/auth/calendar.readonly",
        access_type: "offline",
        prompt: "consent",
        state: state,
      });

      const authUrl =
        "https://accounts.google.com/o/oauth2/v2/auth?" +
        params.toString();

      // Return URL to frontend
      return Response.json({
        url: authUrl,
      });
    }
  ),
};


// This endpoint uses 'publishable' | 'secret' access, apiKey is required.
// Use publishable for Client-facing, key-validated endpoints
// Use secret for Server-to-server, internal calls


/* To invoke locally:

  1. Run `supabase start` (see: https://supabase.com/docs/reference/cli/supabase-start)
  2. Make an HTTP request:

  curl -i --location --request POST 'http://127.0.0.1:54321/functions/v1/google-auth' \
    --header 'apiKey: sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' \
    --data '{"name":"Functions"}'

*/
