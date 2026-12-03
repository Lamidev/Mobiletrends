'use client';

import React, { useCallback, useMemo } from 'react';
import NextLink from 'next/link';
import {
  useRouter as useNextRouter,
  usePathname as useNextPathname,
  useSearchParams as useNextSearchParams,
  useParams as useNextParams,
} from 'next/navigation';

export function useNavigate() {
  const router = useNextRouter();
  return useCallback(
    (to: string | number, options?: { replace?: boolean }) => {
      if (typeof to === 'number') {
        if (typeof window !== 'undefined') {
          window.history.go(to);
        }
      } else {
        if (options?.replace) {
          router.replace(to);
        } else {
          router.push(to);
        }
      }
    },
    [router]
  );
}

export function useLocation() {
  const pathname = useNextPathname() || '/';
  const searchParams = useNextSearchParams();
  const searchStr = searchParams ? searchParams.toString() : '';

  return useMemo(
    () => ({
      pathname,
      search: searchStr ? `?${searchStr}` : '',
      hash: '',
      state: null,
      key: 'default',
    }),
    [pathname, searchStr]
  );
}

export function useSearchParams(): [
  URLSearchParams,
  (nextInit: any, navigateOptions?: { replace?: boolean }) => void
] {
  const router = useNextRouter();
  const searchParams = useNextSearchParams();
  const pathname = useNextPathname();
  const searchStr = searchParams ? searchParams.toString() : '';

  const currentParams = useMemo(
    () => new URLSearchParams(searchStr),
    [searchStr]
  );

  const setSearchParams = useCallback(
    (
      nextInit: URLSearchParams | string | Record<string, string>,
      navigateOptions?: { replace?: boolean }
    ) => {
      const queryString =
        typeof nextInit === 'string'
          ? nextInit.startsWith('?')
            ? nextInit.slice(1)
            : nextInit
          : nextInit instanceof URLSearchParams
          ? nextInit.toString()
          : new URLSearchParams(nextInit).toString();

      const target = queryString ? `${pathname}?${queryString}` : `${pathname}`;
      if (navigateOptions?.replace) {
        router.replace(target);
      } else {
        router.push(target);
      }
    },
    [pathname, router]
  );

  return [currentParams, setSearchParams];
}

export function useParams() {
  const params = useNextParams();
  return (params || {}) as Record<string, string>;
}

export function Link({ to, href, children, className, ...props }: any) {
  const dest = to || href || '#';
  return (
    <NextLink href={dest} className={className} {...props}>
      {children}
    </NextLink>
  );
}

export function Outlet({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const router = useNextRouter();
  React.useEffect(() => {
    if (replace) {
      router.replace(to);
    } else {
      router.push(to);
    }
  }, [router, to, replace]);
  return null;
}

export function useMatch() {
  return null;
}
