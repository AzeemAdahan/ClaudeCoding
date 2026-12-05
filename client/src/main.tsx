import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './index.css';
import { LOCAL, startEngine } from './lib/api';
import { keepUpdated } from './lib/update';

// On the phone build the data lives on the device, so losing signal must not pause anything.
const networkMode = LOCAL ? 'always' : 'online';
const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: false, networkMode }, mutations: { networkMode } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

if (LOCAL) {
  // Start the on-device server straight away so the first screen is not waiting on it.
  startEngine().catch(() => {});
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    addEventListener('load', () => keepUpdated(import.meta.env.BASE_URL + 'sw.js'));
  }
}
