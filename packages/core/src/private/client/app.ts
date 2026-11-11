// @ts-expect-error esbuild vfs
import stamp from "server:stamp";
// @ts-expect-error esbuild vfs
(0, () => stamp)();
// @ts-expect-error esbuild vfs
import * as frontends from "app:frontends";
// @ts-expect-error esbuild vfs
import partition from "app:partition";
import start from "#client/start";

start(partition, frontends);
