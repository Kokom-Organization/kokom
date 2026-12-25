-- Remember current membership and every future member; deleted past memberships cannot be inferred.
CREATE TABLE "financial_members" (
  "group_id" uuid NOT NULL REFERENCES "groups"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL,
  PRIMARY KEY ("group_id", "user_id")
);
INSERT INTO "financial_members" ("group_id", "user_id") SELECT "group_id", "user_id" FROM "memberships" ON CONFLICT DO NOTHING;
CREATE FUNCTION remember_financial_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO financial_members (group_id, user_id) VALUES (NEW.group_id, NEW.user_id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER membership_financial_history AFTER INSERT ON "memberships"
FOR EACH ROW EXECUTE FUNCTION remember_financial_member();
CREATE TABLE "expense_notification_receipts" (
  "event_id" uuid PRIMARY KEY,
  "fingerprint" text NOT NULL,
  "notified" integer NOT NULL CHECK (notified >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
