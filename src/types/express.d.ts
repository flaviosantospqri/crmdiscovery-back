import "express";

declare global {
  namespace Express {
    interface Request {
      adminUser?: {
        id?: string;
        username: string;
        role: "admin" | "commercial";
      };
    }
  }
}

export {};
