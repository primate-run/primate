import type Mode from "#Mode";
import type RequestView from "#request/RequestView";
import type { Dict } from "@rcompat/type";

export type ClientModules = {
  i18n?: {
    locale: string;
  };
};

export type ClientAsset = {
  entrypoint?: string;
  src: string;
  type: "js" | "style";
};

type ClientData<T extends Dict = Dict> = {
  assets: ClientAsset[];
  frontend: string;
  group?: string;
  modules: ClientModules;
  routes?: Record<string, Record<string, { contentType?: string }>>;
  partition: string;
  view: string;
  request: RequestView;
  csr: boolean;
  ssr: boolean;
  mode: Mode;
} & T;

export type { ClientData as default };
