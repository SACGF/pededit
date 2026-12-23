import { useSyncExternalStore } from "react";
import { orderOf, readDateOrderSetting, subscribeDateOrder, type DateOrder, type DateOrderSetting } from "./dateOrder";

// Apart from dateOrder.ts so that the editor warnings, which use it, do not import React.

export function useDateOrderSetting(): DateOrderSetting {
  return useSyncExternalStore(subscribeDateOrder, readDateOrderSetting, () => "auto");
}

export function useDateOrder(): DateOrder {
  return orderOf(useDateOrderSetting());
}
