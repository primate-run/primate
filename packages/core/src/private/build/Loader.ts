import type { FileRef } from "@rcompat/fs";
import type { MaybePromise } from "@rcompat/type";

type LoaderType = "frontend" | "backend";

type LoaderOutput = string | {
  contents?: string;
  errors?: string[];
  watchDirs?: string[];
  watchFiles?: string[];
};

type OnLoad = (file: FileRef, options: {
  build: {
    generation: number;
    id: string;
  };
}) => MaybePromise<LoaderOutput>;

type Loader<T extends LoaderType = LoaderType> = {
  type: T;
  extensions: string[];
  onLoad: OnLoad;
} & (T extends "frontend" ? { client: boolean } : object);

export type { Loader, LoaderOutput, LoaderType, OnLoad };
