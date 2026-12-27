import type { ReactNode } from 'react';

export const metadata = {
  title: 'llm-gateway',
  description: 'Resilient LLM gateway with failover and circuit breaking',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
          margin: 0,
          background: '#fafafa',
          color: '#111',
        }}
      >
        {children}
      </body>
    </html>
  );
}
