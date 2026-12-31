/// <reference types="astro/client" />
declare namespace App {
  interface Locals {
    // the signed-in member of the internal area, if any
    member?: import('./lib/intern/auth').Member;
  }
}
