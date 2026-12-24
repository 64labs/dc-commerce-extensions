This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/zeit/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `pages/index.js`. The page auto-updates as you edit the file.

## Storefront Next cache invalidation

The page `/sfn-cache-invalidation` asks a Storefront Next storefront to refresh its content or its menu and routing. It needs two settings. If one is missing or invalid, the page names it and sends nothing to that target.

**1. Vercel, before the build:** `NEXT_PUBLIC_SFN_INVALIDATION_HOSTS`, the storefront hosts that may receive a request. Separate them with commas, in lowercase, without `https://`, a path or a wildcard. Set it for Preview and Production separately, and redeploy after a change. The value is readable in the built JavaScript.

```
NEXT_PUBLIC_SFN_INVALIDATION_HOSTS=storefront.example.com,storefront-dev.example.com
```

**2. Amplience, in the installation parameters of the extension:**

```json
{
  "sfnTargets": [
    {
      "label": "Example storefront",
      "url": "https://storefront.example.com/action/amplience-cache-invalidation",
      "token": "<token of this storefront>"
    }
  ]
}
```

The token is visible to everyone who can open the extension. Never commit a real one. In the sandbox permissions of the extension, allow both forms and same-origin.

`http://localhost:<port>` targets work only with `npm run dev`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/zeit/next.js/) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/import?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.
