-- Ręczna kolejność zadań firmowych (u566): administrator przeciąga zadania w kolumnie tablicy zadań, kolejność widzą
-- wszyscy (CRM, Mac, aplikacja, ekran TV). NULL — zadanie nieustawione: stoi na górze kolumny, w kolejności priorytetu
-- i terminu (nowe zadania); ustawione mają 10, 20, 30… Osobna kolumna, bo `order_index` używa lejek zapytań.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS board_order integer;
COMMENT ON COLUMN public.tasks.board_order IS 'Ręczna kolejność w kolumnie tablicy zadań firmowych (u566); NULL — wg priorytetu i terminu, na górze.';

-- Zadanie przeniesione do innej kolumny traci ręczną pozycję (staje na górze nowej kolumny wg priorytetu),
-- chyba że ten sam zapis ustawia ją wprost.
CREATE OR REPLACE FUNCTION public.tasks_reset_board_order()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.board_column IS DISTINCT FROM OLD.board_column AND NEW.board_order IS NOT DISTINCT FROM OLD.board_order THEN
    NEW.board_order := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tasks_reset_board_order ON public.tasks;
CREATE TRIGGER tasks_reset_board_order BEFORE UPDATE OF board_column ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks_reset_board_order();
