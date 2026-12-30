import React from 'react';
import Head from 'next/head';
import Navbar from '../components/Navbar';
import AsistenteIaWorkspace from '../modules/asistente-ia/AsistenteIaWorkspace';

export default function AsistenteIaPage() {
  return (
    <div className="min-h-screen bg-[#0b0b0e] text-white flex flex-col">
      <Head>
        <title>Asistente IA | Legión Fénix FC</title>
      </Head>
      <Navbar subtitle="Sandbox Interactivo • Asistente IA" />
      <AsistenteIaWorkspace />
    </div>
  );
}
