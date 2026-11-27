import Head from 'next/head';
import dynamic from 'next/dynamic';

const LibraryApp = dynamic(() => import('@/App'), { ssr: false });

export default function Home() {
  return <>
    <Head>
      <title>Lustre Library — What is Lustre?</title>
      <meta name="description" content="Explore how Lustre separates metadata from file data and serves many clients at once in an interactive pixel-art library." />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    </Head>
    <LibraryApp />
  </>;
}
