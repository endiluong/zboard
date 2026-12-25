# Board engine

`@zboard/core`, `@zboard/dom` and `@zboard/react`, packed in their own repo, [zboard-engine](https://github.com/endiluong/zboard-engine) (MIT). They are kept here because they are not on npm yet, so an install or a Docker build needs no access to that repo.

To take a new version, with zboard-engine next to this repo:

```bash
cd ~/zboard-engine && git pull && npm ci && npm run pack
cd ~/zboard && rm web/vendor/*.tgz && cp ../zboard-engine/packages/dist/zboard-{core,dom,react}-*.tgz web/vendor/
npm install -w web ./web/vendor/*.tgz
```

The engine's version must have changed: npm keeps a checksum of each file in `package-lock.json`. To try a change first, do the same in a copy of this repo.
