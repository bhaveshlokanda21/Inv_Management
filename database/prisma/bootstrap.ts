import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), "../.env.local") });
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

import { PrismaClient, Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function bootstrapClean() {
  const shouldClean = process.argv.includes("--clean");

  if (shouldClean) {
    // Delete transactional & catalog tables in dependency order
    await prisma.$transaction(async (tx) => {
      await tx.stockMovement.deleteMany();
      await tx.saleItem.deleteMany();
      await tx.sale.deleteMany();
      await tx.purchaseItem.deleteMany();
      await tx.purchase.deleteMany();
      await tx.inventory.deleteMany();
      await tx.product.deleteMany();
      await tx.location.deleteMany();
      await tx.category.deleteMany();
      await tx.supplier.deleteMany();
      await tx.auditLog.deleteMany();
      await tx.session.deleteMany();
      // Remove non-admin demo accounts; keep or recreate clean admin account
      await tx.user.deleteMany({
        where: {
          email: { in: ["manager@autospare.local", "employee@autospare.local"] },
        },
      });
    });
  }

  // Clean default AppSetting
  await prisma.appSetting.upsert({
    where: { id: "default" },
    update: shouldClean
      ? {
          shopName: "Auto Spare Parts Shop",
          shopAddress: "",
          shopPhone: "",
          shopEmail: "",
          gstin: null,
          currencyCode: "INR",
          currencySymbol: "₹",
          defaultTaxPercent: new Prisma.Decimal("18.00"),
          allowNegativeStock: false,
          enableReservations: true,
        }
      : {},
    create: {
      id: "default",
      shopName: "Auto Spare Parts Shop",
      shopAddress: "",
      shopPhone: "",
      shopEmail: "",
      gstin: null,
      currencyCode: "INR",
      currencySymbol: "₹",
      defaultTaxPercent: new Prisma.Decimal("18.00"),
      allowNegativeStock: false,
      enableReservations: true,
    },
  });

  // Ensure at least one Admin user exists
  const existingAdmin = await prisma.user.findFirst({
    where: { role: Role.ADMIN, isActive: true },
  });

  if (!existingAdmin) {
    const adminHash = await bcrypt.hash("Admin@123", 10);
    await prisma.user.upsert({
      where: { email: "admin@autospare.local" },
      update: {
        role: Role.ADMIN,
        isActive: true,
        passwordHash: adminHash,
      },
      create: {
        name: "Administrator",
        email: "admin@autospare.local",
        passwordHash: adminHash,
        role: Role.ADMIN,
        isActive: true,
      },
    });
  } else if (shouldClean && existingAdmin.email === "admin@autospare.local") {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { name: "Administrator" },
    });
  }

  const counts = {
    users: await prisma.user.count(),
    categories: await prisma.category.count(),
    locations: await prisma.location.count(),
    products: await prisma.product.count(),
    inventories: await prisma.inventory.count(),
    suppliers: await prisma.supplier.count(),
    purchases: await prisma.purchase.count(),
    sales: await prisma.sale.count(),
    stockMovements: await prisma.stockMovement.count(),
  };

  console.log("Clean bootstrap complete:", JSON.stringify(counts));
}

bootstrapClean()
  .catch((err) => {
    console.error("Bootstrap failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
