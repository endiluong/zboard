# Board engine

`@zboard/core`, `@zboard/dom` and `@zboard/react`, packed in their own repo, [zboard-engine](https://github.com/endiluong/zboard-engine) (MIT). They are kept here because they are not on npm yet, so an install or a Docker build needs no access to that repo.

These files are version 0.1.0, packed at zboard-engine commit `b655e48`. Change this line with every new version.

To take a new version, with zboard-engine next to this repo:

```bash
(cd ~/zboard-engine && git pull && npm ci && npm run pack) &&
  cd ~/zboard && rm web/vendor/*.tgz &&
  cp ../zboard-engine/packages/dist/zboard-{core,dom,react}-*.tgz web/vendor/ &&
  npm uninstall -w web @zboard/core @zboard/dom @zboard/react &&
  npm install -w web ./web/vendor/*.tgz
```

Without the uninstall, npm looks for the new version in a registry. `.npmrc` sends that to an address that doesn't exist, so it fails instead of getting someone else's package from npmjs.com.

The engine's version must have changed: npm keeps a checksum of each file in `package-lock.json`. To try a change first, do the same in a copy of this repo.
