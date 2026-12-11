import { z } from "zod";

export const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/;

export const PROJECT_KEY = /^[A-Z]{2,5}$/;

export const hexColour = z
  .string()
  .regex(HEX_COLOUR, "Use a hex colour like #2563EB");
