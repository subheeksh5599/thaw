import '../../mine/game.css';
import { notFound } from 'next/navigation';
import PlayerPage from '@/components/PlayerPage';
import { who } from '@/lib/names.ts';

type Props = { params: Promise<{ address: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: `${who((await params).address)} | THAW` };
}

export default async function Page({ params }: Props) {
  const { address } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(address)) notFound();
  return <PlayerPage key={address} address={address} />;
}
