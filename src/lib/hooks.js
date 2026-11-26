import { useEffect } from 'react';

// Adds a class to <body> while the component is mounted (the login and share pages use their own backgrounds).
export function useBodyClass(name) {
  useEffect(() => {
    document.body.classList.add(name);
    return () => document.body.classList.remove(name);
  }, [name]);
}

export function useTitle(title) {
  useEffect(() => { document.title = title; }, [title]);
}
