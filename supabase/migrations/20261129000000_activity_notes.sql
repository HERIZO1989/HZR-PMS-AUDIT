-- TASK 66 : rapport d'activite (journalier, mensuel, annuel).
-- Les rubriques que le systeme ne connait pas (salles de reunion, clients fideles, reservations directes, delogements, travaux,
-- flux de demandes de tarifs, reclamations, passation, problemes techniques) sont saisies par jour dans cette table.
-- Table reservee au backend (cle service), RLS activee sans politique.

CREATE TABLE IF NOT EXISTS public.activity_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  note_date date NOT NULL,
  sdr text,
  loyal_rooms text,
  direct_rooms text,
  evictions integer CHECK (evictions IS NULL OR evictions >= 0),
  works integer CHECK (works IS NULL OR works >= 0),
  rate_requests integer CHECK (rate_requests IS NULL OR rate_requests >= 0),
  complaints text,
  handover text,
  tech_issues text,
  updated_by uuid REFERENCES public.staff_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_notes_hotel_date UNIQUE (hotel_id, note_date)
);

ALTER TABLE public.activity_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.activity_notes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.activity_notes TO service_role;
