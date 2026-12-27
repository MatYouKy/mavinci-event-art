import { WhiteboardEditor } from '@/components/whiteboards/WhiteboardEditor';

export const metadata = { title: 'Tablica' };

// Tablica na pełnym ekranie (nad menu CRM) — powrót strzałką w nagłówku tablicy.
export default function WhiteboardPage({ params }: { params: { id: string } }) {
  return (
    <div className="fixed inset-0 z-[60]">
      <WhiteboardEditor boardId={params.id} />
    </div>
  );
}
