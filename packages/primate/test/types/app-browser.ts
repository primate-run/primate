import type { AppFacade } from "primate/app";

declare const configured: AppFacade;

void configured.i18n;
// @ts-expect-error the browser facade has no server-side view registry
void configured.views;
