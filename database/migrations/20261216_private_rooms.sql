CREATE TABLE IF NOT EXISTS club_private_rooms (
 owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL DEFAULT 'Meu quarto' CHECK (char_length(name) BETWEEN 1 AND 80),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS club_room_guests (
 owner_id UUID NOT NULL REFERENCES club_private_rooms(owner_id) ON DELETE CASCADE,
 guest_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(owner_id,guest_id),
 CHECK(owner_id<>guest_id)
);
