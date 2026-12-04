import { useEffect, useState } from 'react';
import { getHello } from './api';

export function App() {
  const [title, setTitle] = useState('Nosso Lar');
  const [error, setError] = useState('');

  useEffect(() => {
    getHello()
      .then((hello) => setTitle(hello.home_name))
      .catch(() => setError('Não deu para falar com a casa.'));
  }, []);

  return (
    <main>
      <h1>{title}</h1>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
