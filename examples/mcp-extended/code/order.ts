import { quantity } from "./quantity";
export function canShip(count: number) {
  return quantity(count) > 0;
}
