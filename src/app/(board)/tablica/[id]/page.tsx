import WhiteboardEmbed from '@/components/whiteboards/WhiteboardEmbed';

export default function WhiteboardEmbedPage({ params, searchParams }: { params: { id: string }; searchParams: { client?: string } }) {
  const client = searchParams.client === 'tablet' ? 'tablet' : searchParams.client === 'mac' ? 'mac' : 'web';
  return <WhiteboardEmbed boardId={params.id} client={client} />;
}
