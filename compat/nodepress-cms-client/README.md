# @nodepress-cms/client → @kodecms/client

NodePress is now **KodeCMS**, and its JavaScript client moved to [`@kodecms/client`](https://www.npmjs.com/package/@kodecms/client).

This package only re-exports `@kodecms/client`, so existing code keeps working. To switch:

```bash
npm uninstall @nodepress-cms/client
npm install @kodecms/client
```

Then change imports from `@nodepress-cms/client` to `@kodecms/client` (and `@nodepress-cms/client/preview` to `@kodecms/client/preview`). Nothing else changes.
