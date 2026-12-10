import { useEffect, useState } from 'react';
import { AdventurePage } from './AdventurePage.tsx';
import { CreateCharacterPage } from './CreateCharacterPage.tsx';
import { LibraryPage } from './LibraryPage.tsx';
import { parseRoute } from './routes.ts';

const readRoute = () => parseRoute(window.location.hash);

// Hash routes so a reload or the back button returns to the same screen.
export function App() {
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  switch (route.page) {
    case 'library':
      return <LibraryPage />;
    case 'create':
      return <CreateCharacterPage />;
    case 'adventure':
      return <AdventurePage key={route.id} id={route.id} />;
  }
}
