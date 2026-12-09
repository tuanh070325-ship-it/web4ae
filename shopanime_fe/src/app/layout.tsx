import type { Metadata } from 'next';
import Script from 'next/script';
import type { ReactNode } from 'react';
import '../index.css';

export const metadata: Metadata = {
  title: 'AkibaCore',
  description: 'Manga and comic shop',
  icons: {
    icon: '/img/logo_4k_icon.svg',
    shortcut: '/img/logo_4k_icon.svg',
    apple: '/img/logo_4k_icon.svg',
  },
};

const antiFoucThemeScript = `
(function () {
  try {
    var stored = localStorage.getItem('akibacore_theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var isLight = stored === 'light' || (stored === 'system' && !prefersDark);
    var root = document.documentElement;
    if (isLight) {
      root.classList.remove('dark');
      root.classList.add('light');
      root.dataset.theme = 'light';
      root.style.colorScheme = 'light';
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.dataset.theme = 'dark';
      root.style.colorScheme = 'dark';
    }
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`.trim();

const extensionAttributeCleanup = `
(function () {
  function cleanNode(node) {
    if (!node || node.nodeType !== 1) {
      return;
    }

    if (node.hasAttribute && node.hasAttribute('bis_skin_checked')) {
      node.removeAttribute('bis_skin_checked');
    }

    if (node.querySelectorAll) {
      node.querySelectorAll('[bis_skin_checked]').forEach(function (element) {
        element.removeAttribute('bis_skin_checked');
      });
    }
  }

  cleanNode(document.documentElement);

  var observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      cleanNode(mutation.target);
      mutation.addedNodes && mutation.addedNodes.forEach(cleanNode);
    });
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['bis_skin_checked', 'bis_register'],
    childList: true,
    subtree: true
  });

  document.addEventListener('readystatechange', function () {
    cleanNode(document.documentElement);
  });

  document.addEventListener('DOMContentLoaded', function () {
    cleanNode(document.documentElement);
  });

  window.addEventListener('load', function () {
    cleanNode(document.documentElement);
    window.setTimeout(function () {
      cleanNode(document.documentElement);
      observer.disconnect();
    }, 15000);
  });
})();
`.trim();

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="vi" className="dark" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Script
          id="akibacore-anti-fouc-theme"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: antiFoucThemeScript }}
        />
        <Script
          id="akibacore-extension-attribute-cleanup"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: extensionAttributeCleanup }}
        />
        {children}
      </body>
    </html>
  );
}
