CREATE TABLE IF NOT EXISTS api_tokens (
    id uuid PRIMARY KEY,
    user_id text NOT NULL REFERENCES app_users(google_sub) ON DELETE CASCADE,
    name text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 64),
    token_prefix text NOT NULL CHECK (char_length(token_prefix) <= 20),
    token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    scopes text[] NOT NULL CHECK (
        cardinality(scopes) > 0
        AND scopes <@ ARRAY['editor:read', 'editor:write', 'editor:review']::text[]
    ),
    expires_at timestamptz,
    last_used_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_tokens_user_active_idx
    ON api_tokens (user_id, created_at DESC)
    WHERE revoked_at IS NULL;
