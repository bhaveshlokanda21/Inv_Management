import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), "../.env.local") });
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

import {
  PrismaClient,
  Role,
  LocationType,
  MovementType,
  AdjustmentReason,
  PurchaseStatus,
  PaymentStatus,
  SaleStatus,
  Prisma,
} from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

export async function seedDatabase(client: PrismaClient = prisma) {
  // 1. Default App Settings
  await client.appSetting.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      shopName: "Apex Auto Spares & Parts",
      shopAddress: "142 Motor Market Road, Industrial Area, Phase II",
      shopPhone: "+91 98765 43210",
      shopEmail: "ops@apexautospares.local",
      gstin: "27AABCA1234F1Z5",
      currencyCode: "INR",
      currencySymbol: "₹",
      defaultTaxPercent: new Prisma.Decimal("18.00"),
      allowNegativeStock: false,
      enableReservations: true,
    },
  });

  // 2. Users
  const adminHash = await bcrypt.hash("Admin@123", 10);
  const managerHash = await bcrypt.hash("Manager@123", 10);
  const employeeHash = await bcrypt.hash("Employee@123", 10);

  const admin = await client.user.upsert({
    where: { email: "admin@autospare.local" },
    update: {},
    create: {
      name: "Rajesh Sharma",
      email: "admin@autospare.local",
      passwordHash: adminHash,
      role: Role.ADMIN,
      isActive: true,
    },
  });

  const manager = await client.user.upsert({
    where: { email: "manager@autospare.local" },
    update: {},
    create: {
      name: "Vikram Patel",
      email: "manager@autospare.local",
      passwordHash: managerHash,
      role: Role.MANAGER,
      isActive: true,
    },
  });

  const employee = await client.user.upsert({
    where: { email: "employee@autospare.local" },
    update: {},
    create: {
      name: "Anita Verma",
      email: "employee@autospare.local",
      passwordHash: employeeHash,
      role: Role.EMPLOYEE,
      isActive: true,
    },
  });

  // 3. Categories & Subcategories
  const categoryDefs = [
    { name: "Engine Components", slug: "engine-components", description: "Internal engine parts, gaskets, mounts, and timing components" },
    { name: "Brake Systems", slug: "brake-systems", description: "Brake pads, rotors, calipers, and hydraulic lines" },
    { name: "Electrical Components", slug: "electrical-components", description: "Batteries, lighting, alternators, starters, and ignition" },
    { name: "Filters", slug: "filters", description: "Air, oil, cabin, and fuel filtration elements" },
    { name: "Lubricants & Fluids", slug: "lubricants-fluids", description: "Engine oils, transmission fluids, coolants, and brake fluids" },
    { name: "Suspension & Steering", slug: "suspension-steering", description: "Struts, shock absorbers, control arms, and tie rods" },
    { name: "Transmission & Clutch", slug: "transmission-clutch", description: "Clutch kits, flywheels, bearings, and drivetrain parts" },
    { name: "Cooling Systems", slug: "cooling-systems", description: "Radiators, hoses, thermostats, and water pumps" },
    { name: "Belts & Bearings", slug: "belts-bearings", description: "Serpentine belts, timing belts, wheel & hub bearings" },
    { name: "Body Parts & Accessories", slug: "body-parts-accessories", description: "Mirrors, wipers, bumpers, and exterior accessories" },
  ];

  const categories: Record<string, string> = {};
  for (const cat of categoryDefs) {
    const created = await client.category.upsert({
      where: { slug: cat.slug },
      update: {},
      create: cat,
    });
    categories[cat.slug] = created.id;
  }

  const subCategories = [
    { name: "Brake Pads", slug: "brake-pads", parentId: categories["brake-systems"], description: "Front and rear disc brake pad sets" },
    { name: "Air & Oil Filters", slug: "air-oil-filters", parentId: categories["filters"], description: "Primary intake air and engine oil spin-on/cartridge filters" },
    { name: "Spark & Ignition", slug: "spark-ignition", parentId: categories["electrical-components"], description: "Spark plugs, ignition coils, and glow plugs" },
  ];
  for (const sub of subCategories) {
    const created = await client.category.upsert({
      where: { slug: sub.slug },
      update: {},
      create: sub,
    });
    categories[sub.slug] = created.id;
  }

  // 4. Hierarchical Storage Locations
  async function ensureLocation(data: {
    name: string;
    segmentCode: string;
    code: string;
    type: LocationType;
    parentId: string | null;
    warehouseId: string | null;
    path: string;
    capacity?: number;
  }) {
    const existing = await client.location.findUnique({ where: { code: data.code } });
    if (existing) return existing;
    const created = await client.location.create({
      data: {
        name: data.name,
        segmentCode: data.segmentCode,
        code: data.code,
        type: data.type,
        parentId: data.parentId,
        warehouseId: data.warehouseId,
        path: data.path,
        capacity: data.capacity,
      },
    });
    if (!data.warehouseId && data.type === LocationType.WAREHOUSE) {
      return client.location.update({
        where: { id: created.id },
        data: { warehouseId: created.id },
      });
    }
    return created;
  }

  const whA = await ensureLocation({
    name: "Warehouse A",
    segmentCode: "WH-A",
    code: "WH-A",
    type: LocationType.WAREHOUSE,
    parentId: null,
    warehouseId: null,
    path: "Warehouse A",
  });

  const whARowA = await ensureLocation({
    name: "Row A",
    segmentCode: "ROW-A",
    code: "WH-A-ROW-A",
    type: LocationType.ROW,
    parentId: whA.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A",
  });

  const whARowARack01 = await ensureLocation({
    name: "Rack 01",
    segmentCode: "RACK-01",
    code: "WH-A-ROW-A-RACK-01",
    type: LocationType.RACK,
    parentId: whARowA.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01",
  });

  const whARowARack01Shelf01 = await ensureLocation({
    name: "Shelf 01",
    segmentCode: "SHELF-01",
    code: "WH-A-ROW-A-RACK-01-SHELF-01",
    type: LocationType.SHELF,
    parentId: whARowARack01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01 → Shelf 01",
  });

  const whARowARack01Shelf02 = await ensureLocation({
    name: "Shelf 02",
    segmentCode: "SHELF-02",
    code: "WH-A-ROW-A-RACK-01-SHELF-02",
    type: LocationType.SHELF,
    parentId: whARowARack01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01 → Shelf 02",
  });

  const drawerA1S1D1 = await ensureLocation({
    name: "Drawer 01",
    segmentCode: "DRAWER-01",
    code: "WH-A-ROW-A-RACK-01-SHELF-01-DRAWER-01",
    type: LocationType.DRAWER,
    parentId: whARowARack01Shelf01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01 → Shelf 01 → Drawer 01",
    capacity: 150,
  });

  const drawerA1S1D2 = await ensureLocation({
    name: "Drawer 02",
    segmentCode: "DRAWER-02",
    code: "WH-A-ROW-A-RACK-01-SHELF-01-DRAWER-02",
    type: LocationType.DRAWER,
    parentId: whARowARack01Shelf01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01 → Shelf 01 → Drawer 02",
    capacity: 120,
  });

  const drawerA1S2D4 = await ensureLocation({
    name: "Drawer 04",
    segmentCode: "DRAWER-04",
    code: "WH-A-ROW-A-RACK-01-SHELF-02-DRAWER-04",
    type: LocationType.DRAWER,
    parentId: whARowARack01Shelf02.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row A → Rack 01 → Shelf 02 → Drawer 04",
    capacity: 100,
  });

  const whARowB = await ensureLocation({
    name: "Row B",
    segmentCode: "ROW-B",
    code: "WH-A-ROW-B",
    type: LocationType.ROW,
    parentId: whA.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row B",
  });

  const whARowBRack03 = await ensureLocation({
    name: "Rack 03",
    segmentCode: "RACK-03",
    code: "WH-A-ROW-B-RACK-03",
    type: LocationType.RACK,
    parentId: whARowB.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row B → Rack 03",
  });

  const whARowBRack03Shelf01 = await ensureLocation({
    name: "Shelf 01",
    segmentCode: "SHELF-01",
    code: "WH-A-ROW-B-RACK-03-SHELF-01",
    type: LocationType.SHELF,
    parentId: whARowBRack03.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row B → Rack 03 → Shelf 01",
  });

  const drawerB3S1D2 = await ensureLocation({
    name: "Drawer 02",
    segmentCode: "DRAWER-02",
    code: "WH-A-ROW-B-RACK-03-SHELF-01-DRAWER-02",
    type: LocationType.DRAWER,
    parentId: whARowBRack03Shelf01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Row B → Rack 03 → Shelf 01 → Drawer 02",
    capacity: 80,
  });

  const whAZoneLub = await ensureLocation({
    name: "Fluids & Heavy Zone",
    segmentCode: "ZONE-FL",
    code: "WH-A-ZONE-FL",
    type: LocationType.ZONE,
    parentId: whA.id,
    warehouseId: whA.id,
    path: "Warehouse A → Fluids & Heavy Zone",
  });

  const whAZoneLubRack01 = await ensureLocation({
    name: "Rack 01",
    segmentCode: "RACK-01",
    code: "WH-A-ZONE-FL-RACK-01",
    type: LocationType.RACK,
    parentId: whAZoneLub.id,
    warehouseId: whA.id,
    path: "Warehouse A → Fluids & Heavy Zone → Rack 01",
  });

  const shelfFluids01 = await ensureLocation({
    name: "Shelf 01",
    segmentCode: "SHELF-01",
    code: "WH-A-ZONE-FL-RACK-01-SHELF-01",
    type: LocationType.SHELF,
    parentId: whAZoneLubRack01.id,
    warehouseId: whA.id,
    path: "Warehouse A → Fluids & Heavy Zone → Rack 01 → Shelf 01",
    capacity: 200,
  });

  const whB = await ensureLocation({
    name: "Warehouse B (Overflow)",
    segmentCode: "WH-B",
    code: "WH-B",
    type: LocationType.WAREHOUSE,
    parentId: null,
    warehouseId: null,
    path: "Warehouse B (Overflow)",
  });

  const whBZoneMain = await ensureLocation({
    name: "Main Zone",
    segmentCode: "ZONE-M",
    code: "WH-B-ZONE-M",
    type: LocationType.ZONE,
    parentId: whB.id,
    warehouseId: whB.id,
    path: "Warehouse B (Overflow) → Main Zone",
  });

  const whBShelf01 = await ensureLocation({
    name: "Shelf 01",
    segmentCode: "SHELF-01",
    code: "WH-B-ZONE-M-SHELF-01",
    type: LocationType.SHELF,
    parentId: whBZoneMain.id,
    warehouseId: whB.id,
    path: "Warehouse B (Overflow) → Main Zone → Shelf 01",
    capacity: 150,
  });

  // 5. Suppliers
  const existingSuppliers = await client.supplier.count();
  let supBosch, supBrembo, supCastrol, supExide;
  if (existingSuppliers === 0) {
    supBosch = await client.supplier.create({
      data: {
        name: "Bosch Auto Mobility Distributors",
        contactPerson: "Suresh Nair",
        phone: "+91 98201 11223",
        email: "orders@boschdist.example",
        address: "Plot 44, Peenya Industrial Area, Bengaluru",
        gstin: "29AAACB4567D1Z2",
        notes: "Primary OEM supplier for filters, spark plugs, and electricals",
      },
    });
    supBrembo = await client.supplier.create({
      data: {
        name: "Brembo & Valeo Parts India",
        contactPerson: "Meera Kulkarni",
        phone: "+91 98220 33445",
        email: "supply@brembovaleo.example",
        address: "MIDC Chakan, Pune",
        gstin: "27AABCB8912E1Z9",
        notes: "Brake pads, rotors, and clutch assemblies",
      },
    });
    supCastrol = await client.supplier.create({
      data: {
        name: "Castrol & Mahle Wholesale Hub",
        contactPerson: "Arjun Malhotra",
        phone: "+91 98111 77889",
        email: "dispatch@castrolmahle.example",
        address: "Sector 18, Gurugram",
        gstin: "06AAACC3421F1Z1",
        notes: "Synthetic engine oils, coolants, and filters",
      },
    });
    supExide = await client.supplier.create({
      data: {
        name: "Exide & Monroe Chassis Supply",
        contactPerson: "Deepak Joshi",
        phone: "+91 98450 55667",
        email: "sales@exidemonroe.example",
        address: "Guindy Industrial Estate, Chennai",
        gstin: "33AAACE9988G1Z3",
        notes: "Batteries, shock absorbers, and suspension components",
      },
    });
  } else {
    const allSups = await client.supplier.findMany({ orderBy: { createdAt: "asc" } });
    [supBosch, supBrembo, supCastrol, supExide] = allSups;
  }

  // 6. Products + Initial Stock + Sample Purchases & Sales (only if no products exist yet)
  const existingProducts = await client.product.count();
  if (existingProducts > 0) {
    return { admin, manager, employee };
  }

  const productDefs = [
    {
      sku: "BP-001",
      name: "Ceramic Front Brake Pads (Set of 4)",
      description: "Low-dust ceramic disc brake pad set with anti-squeal shims",
      categoryId: categories["brake-pads"],
      brand: "Brembo",
      vehicleMake: "Hyundai / Kia",
      vehicleModel: "Creta / Seltos",
      vehicleYear: "2019-2025",
      partNumber: "BRM-P30098",
      barcode: "8901001000011",
      purchasePrice: "1450.00",
      sellingPrice: "2150.00",
      minStockThreshold: 10,
      unit: "SET",
      stock: [
        { locationId: drawerA1S2D4.id, qty: 27 }, // 27 - 2 sold = 25
        { locationId: drawerB3S1D2.id, qty: 10 },
      ],
    },
    {
      sku: "EO-5W30-4L",
      name: "Edge Full Synthetic Engine Oil 5W-30 (4L)",
      description: "API SP / ACEA C3 high-performance synthetic motor oil",
      categoryId: categories["lubricants-fluids"],
      brand: "Castrol",
      vehicleMake: "Multi-Brand",
      vehicleModel: "Petrol & Diesel SUV/Sedan",
      vehicleYear: "2015-2025",
      partNumber: "CAS-5W30-4L",
      barcode: "8901001000028",
      purchasePrice: "1820.00",
      sellingPrice: "2490.00",
      minStockThreshold: 12,
      unit: "CAN",
      stock: [{ locationId: shelfFluids01.id, qty: 46 }], // 46 - 4 sold = 42
    },
    {
      sku: "AF-204",
      name: "Pleated Engine Air Filter",
      description: "High-flow cellulose media air filter element",
      categoryId: categories["air-oil-filters"],
      brand: "Mahle",
      vehicleMake: "Maruti Suzuki",
      vehicleModel: "Swift / Baleno / Dzire",
      vehicleYear: "2017-2024",
      partNumber: "MHL-LX4120",
      barcode: "8901001000035",
      purchasePrice: "210.00",
      sellingPrice: "360.00",
      minStockThreshold: 15,
      unit: "PCS",
      stock: [{ locationId: drawerA1S1D1.id, qty: 6 }], // Low stock!
    },
    {
      sku: "OF-118",
      name: "Spin-On Engine Oil Filter",
      description: "Anti-drainback silicone valve spin-on oil filter",
      categoryId: categories["air-oil-filters"],
      brand: "Bosch",
      vehicleMake: "Toyota",
      vehicleModel: "Innova Crysta / Fortuner",
      vehicleYear: "2016-2025",
      partNumber: "BSH-0986AF0118",
      barcode: "8901001000042",
      purchasePrice: "280.00",
      sellingPrice: "450.00",
      minStockThreshold: 20,
      unit: "PCS",
      stock: [{ locationId: drawerA1S1D1.id, qty: 8 }], // 8 opening + 40 PO-1 = 48
    },
    {
      sku: "SP-IR9",
      name: "Iridium IX Spark Plug",
      description: "Laser-welded iridium center electrode spark plug",
      categoryId: categories["spark-ignition"],
      brand: "NGK",
      vehicleMake: "Honda",
      vehicleModel: "City / Amaze / Civic",
      vehicleYear: "2014-2024",
      partNumber: "NGK-IZFR6K11",
      barcode: "8901001000059",
      purchasePrice: "390.00",
      sellingPrice: "620.00",
      minStockThreshold: 16,
      unit: "PCS",
      stock: [{ locationId: drawerA1S1D2.id, qty: 72 }], // 72 - 8 sold = 64
    },
    {
      sku: "CP-772",
      name: "Heavy Duty Clutch Plate & Cover Kit",
      description: "Complete 215mm pressure plate, clutch disc, and release bearing",
      categoryId: categories["transmission-clutch"],
      brand: "Valeo",
      vehicleMake: "Tata",
      vehicleModel: "Nexon / Harrier",
      vehicleYear: "2018-2024",
      partNumber: "VLO-832772",
      barcode: "8901001000066",
      purchasePrice: "4200.00",
      sellingPrice: "5850.00",
      minStockThreshold: 4,
      unit: "SET",
      stock: [{ locationId: whBShelf01.id, qty: 3 }], // Low stock!
    },
    {
      sku: "BAT-DIN60",
      name: "12V 60Ah Maintenance-Free Car Battery",
      description: "DIN60 high-cranking AGM automotive battery",
      categoryId: categories["electrical-components"],
      brand: "Exide",
      vehicleMake: "Volkswagen / Skoda",
      vehicleModel: "Polo / Vento / Kushaq",
      vehicleYear: "2015-2025",
      partNumber: "EXD-DIN60PRO",
      barcode: "8901001000073",
      purchasePrice: "4850.00",
      sellingPrice: "6400.00",
      minStockThreshold: 5,
      unit: "PCS",
      stock: [{ locationId: shelfFluids01.id, qty: 9 }],
    },
    {
      sku: "HL-LED-H4",
      name: "Ultinon Pro H4 LED Headlight Bulb Pair",
      description: "6000K cool white dual-beam LED upgrade kit",
      categoryId: categories["electrical-components"],
      brand: "Philips",
      vehicleMake: "Universal",
      vehicleModel: "H4 Socket Vehicles",
      vehicleYear: "2010-2025",
      partNumber: "PHL-11342U50",
      barcode: "8901001000080",
      purchasePrice: "1950.00",
      sellingPrice: "2950.00",
      minStockThreshold: 8,
      unit: "PAIR",
      stock: [{ locationId: drawerA1S1D2.id, qty: 0 }], // Out of stock!
    },
    {
      sku: "TL-RH-09",
      name: "LED Tail Light Assembly (Right)",
      description: "OEM-grade rear combination tail lamp housing",
      categoryId: categories["body-parts-accessories"],
      brand: "Lumax",
      vehicleMake: "Mahindra",
      vehicleModel: "Scorpio-N / XUV700",
      vehicleYear: "2021-2025",
      partNumber: "LMX-220-TL-R",
      barcode: "8901001000097",
      purchasePrice: "2600.00",
      sellingPrice: "3750.00",
      minStockThreshold: 3,
      unit: "PCS",
      stock: [{ locationId: whBShelf01.id, qty: 5 }],
    },
    {
      sku: "BLT-6PK18",
      name: "6PK1840 EPDM Serpentine Drive Belt",
      description: "Ribbed V-belt for alternator, AC compressor, and power steering",
      categoryId: categories["belts-bearings"],
      brand: "Gates",
      vehicleMake: "Ford",
      vehicleModel: "EcoSport / Endeavour",
      vehicleYear: "2016-2022",
      partNumber: "GTS-6PK1840",
      barcode: "8901001000103",
      purchasePrice: "520.00",
      sellingPrice: "840.00",
      minStockThreshold: 10,
      unit: "PCS",
      stock: [{ locationId: drawerA1S2D4.id, qty: 18 }],
    },
    {
      sku: "BRG-HUB42",
      name: "Front Wheel Hub Bearing Assembly (ABS)",
      description: "Sealed double-row angular contact hub bearing with magnetic ABS ring",
      categoryId: categories["belts-bearings"],
      brand: "SKF",
      vehicleMake: "Hyundai",
      vehicleModel: "i20 / Verna",
      vehicleYear: "2015-2024",
      partNumber: "SKF-VKBA6842",
      barcode: "8901001000110",
      purchasePrice: "1380.00",
      sellingPrice: "1990.00",
      minStockThreshold: 6,
      unit: "PCS",
      stock: [{ locationId: drawerB3S1D2.id, qty: 4 }], // Low stock!
    },
    {
      sku: "SUS-STR05",
      name: "Gas-Charged Front Shock Absorber Strut",
      description: "Twin-tube nitrogen pressurized MacPherson strut",
      categoryId: categories["suspension-steering"],
      brand: "Monroe",
      vehicleMake: "Maruti Suzuki",
      vehicleModel: "Vitara Brezza / Grand Vitara",
      vehicleYear: "2018-2025",
      partNumber: "MNR-G8405",
      barcode: "8901001000127",
      purchasePrice: "2150.00",
      sellingPrice: "3100.00",
      minStockThreshold: 6,
      unit: "PCS",
      stock: [{ locationId: whBShelf01.id, qty: 12 }],
    },
    {
      sku: "CL-RAD14",
      name: "Long-Life OAT Radiator Coolant Concentrate (1L)",
      description: "Ethylene glycol silicate-free pink coolant concentrate",
      categoryId: categories["cooling-systems"],
      brand: "Prestone",
      vehicleMake: "Universal",
      vehicleModel: "All Passenger Vehicles",
      vehicleYear: "2010-2025",
      partNumber: "PRS-AF2100",
      barcode: "8901001000134",
      purchasePrice: "290.00",
      sellingPrice: "440.00",
      minStockThreshold: 12,
      unit: "BTL",
      stock: [{ locationId: shelfFluids01.id, qty: 30 }],
    },
    {
      sku: "BD-ROT280",
      name: "Ventilated Front Brake Rotor Disc (280mm)",
      description: "High-carbon coated ventilated disc rotor (single piece)",
      categoryId: categories["brake-systems"],
      brand: "Brembo",
      vehicleMake: "Volkswagen",
      vehicleModel: "Virtus / Taigun",
      vehicleYear: "2021-2025",
      partNumber: "BRM-09A82011",
      barcode: "8901001000141",
      purchasePrice: "2350.00",
      sellingPrice: "3390.00",
      minStockThreshold: 6,
      unit: "PCS",
      stock: [{ locationId: drawerB3S1D2.id, qty: 0 }], // Out of stock!
    },
  ];

  const createdProducts: Record<string, { id: string; sku: string; purchasePrice: Prisma.Decimal; sellingPrice: Prisma.Decimal }> = {};

  const daysAgo = (d: number) => new Date(Date.now() - d * 86400 * 1000);

  for (const p of productDefs) {
    const totalQty = p.stock.reduce((sum, s) => sum + s.qty, 0);
    const product = await client.product.create({
      data: {
        sku: p.sku,
        name: p.name,
        description: p.description,
        categoryId: p.categoryId,
        brand: p.brand,
        vehicleMake: p.vehicleMake,
        vehicleModel: p.vehicleModel,
        vehicleYear: p.vehicleYear,
        partNumber: p.partNumber,
        barcode: p.barcode,
        purchasePrice: new Prisma.Decimal(p.purchasePrice),
        weightedAvgCost: new Prisma.Decimal(p.purchasePrice),
        sellingPrice: new Prisma.Decimal(p.sellingPrice),
        minStockThreshold: p.minStockThreshold,
        unit: p.unit,
        totalQuantity: totalQty,
      },
    });
    createdProducts[p.sku] = product;

    for (const s of p.stock) {
      if (s.qty > 0) {
        await client.inventory.create({
          data: {
            productId: product.id,
            locationId: s.locationId,
            quantity: s.qty,
            reservedQuantity: 0,
          },
        });
        await client.stockMovement.create({
          data: {
            productId: product.id,
            movementType: MovementType.ADJUSTMENT,
            quantity: s.qty,
            quantityDelta: s.qty,
            unitCost: new Prisma.Decimal(p.purchasePrice),
            destinationLocationId: s.locationId,
            referenceType: "OPENING_STOCK",
            referenceNumber: "INIT-SEED",
            adjustmentReason: AdjustmentReason.OPENING_STOCK,
            notes: "Initial opening inventory balance",
            performedById: admin.id,
            createdAt: daysAgo(7),
          },
        });
      }
    }
  }

  // 7. Sample Completed & Pending Purchases (consistent with stock movements)
  if (supBosch && supBrembo) {
    const po1 = await client.purchase.create({
      data: {
        purchaseNumber: "PO-202612-0001",
        supplierId: supBosch.id,
        purchaseDate: daysAgo(5),
        invoiceNumber: "BSH-INV-9921",
        status: PurchaseStatus.RECEIVED,
        paymentStatus: PaymentStatus.PAID,
        subtotal: new Prisma.Decimal("11200.00"),
        discountAmount: new Prisma.Decimal("200.00"),
        taxPercent: new Prisma.Decimal("18.00"),
        taxAmount: new Prisma.Decimal("1980.00"),
        totalAmount: new Prisma.Decimal("12980.00"),
        notes: "Monthly filter restock",
        createdById: manager.id,
        receivedAt: daysAgo(4),
        items: {
          create: [
            {
              productId: createdProducts["OF-118"].id,
              quantityOrdered: 40,
              quantityReceived: 40,
              unitPrice: new Prisma.Decimal("280.00"),
              discount: new Prisma.Decimal("200.00"),
              taxPercent: new Prisma.Decimal("18.00"),
              taxAmount: new Prisma.Decimal("1980.00"),
              lineTotal: new Prisma.Decimal("12980.00"),
              defaultLocationId: drawerA1S1D1.id,
            },
          ],
        },
      },
    });

    await client.stockMovement.create({
      data: {
        productId: createdProducts["OF-118"].id,
        movementType: MovementType.PURCHASE_IN,
        quantity: 40,
        quantityDelta: 40,
        unitCost: new Prisma.Decimal("280.00"),
        destinationLocationId: drawerA1S1D1.id,
        referenceType: "PURCHASE",
        referenceId: po1.id,
        referenceNumber: po1.purchaseNumber,
        purchaseId: po1.id,
        notes: "Received PO-202612-0001",
        performedById: manager.id,
        createdAt: daysAgo(4),
      },
    });

    await client.inventory.update({
      where: {
        productId_locationId: {
          productId: createdProducts["OF-118"].id,
          locationId: drawerA1S1D1.id,
        },
      },
      data: { quantity: { increment: 40 } },
    });
    await client.product.update({
      where: { id: createdProducts["OF-118"].id },
      data: { totalQuantity: { increment: 40 } },
    });

    await client.purchase.create({
      data: {
        purchaseNumber: "PO-202612-0002",
        supplierId: supBrembo.id,
        purchaseDate: daysAgo(1),
        invoiceNumber: "BRM-PRO-441",
        status: PurchaseStatus.PENDING,
        paymentStatus: PaymentStatus.UNPAID,
        subtotal: new Prisma.Decimal("23500.00"),
        discountAmount: new Prisma.Decimal("0.00"),
        taxPercent: new Prisma.Decimal("18.00"),
        taxAmount: new Prisma.Decimal("4230.00"),
        totalAmount: new Prisma.Decimal("27730.00"),
        notes: "Emergency restock for out-of-stock brake rotors",
        createdById: manager.id,
        items: {
          create: [
            {
              productId: createdProducts["BD-ROT280"].id,
              quantityOrdered: 10,
              quantityReceived: 0,
              unitPrice: new Prisma.Decimal("2350.00"),
              discount: new Prisma.Decimal("0.00"),
              taxPercent: new Prisma.Decimal("18.00"),
              taxAmount: new Prisma.Decimal("4230.00"),
              lineTotal: new Prisma.Decimal("27730.00"),
              defaultLocationId: drawerB3S1D2.id,
            },
          ],
        },
      },
    });
  }

  // 8. Sample Historical Sales (for analytics charts & sales history)
  const saleSeeds = [
    {
      salesNumber: "SAL-202612-0001",
      customerName: "Metro Car Care Workshop",
      customerPhone: "+91 98990 12345",
      saleDate: daysAgo(3),
      sku: "BP-001",
      locationId: drawerA1S2D4.id,
      qty: 2,
      unitPrice: "2150.00",
      cost: "1450.00",
    },
    {
      salesNumber: "SAL-202612-0002",
      customerName: "Rohan Motors",
      customerPhone: "+91 97654 22331",
      saleDate: daysAgo(2),
      sku: "EO-5W30-4L",
      locationId: shelfFluids01.id,
      qty: 4,
      unitPrice: "2490.00",
      cost: "1820.00",
    },
    {
      salesNumber: "SAL-202612-0003",
      customerName: "Walk-in Customer",
      customerPhone: null,
      saleDate: daysAgo(1),
      sku: "SP-IR9",
      locationId: drawerA1S1D2.id,
      qty: 8,
      unitPrice: "620.00",
      cost: "390.00",
    },
  ];

  for (const s of saleSeeds) {
    const prod = createdProducts[s.sku];
    const subtotal = new Prisma.Decimal(s.unitPrice).mul(s.qty);
    const taxAmount = subtotal.mul("0.18").toDecimalPlaces(2);
    const totalAmount = subtotal.add(taxAmount);

    const sale = await client.sale.create({
      data: {
        salesNumber: s.salesNumber,
        customerName: s.customerName,
        customerPhone: s.customerPhone,
        saleDate: s.saleDate,
        status: SaleStatus.COMPLETED,
        paymentStatus: PaymentStatus.PAID,
        subtotal,
        discountAmount: new Prisma.Decimal("0.00"),
        taxPercent: new Prisma.Decimal("18.00"),
        taxAmount,
        totalAmount,
        createdById: employee.id,
        items: {
          create: [
            {
              productId: prod.id,
              locationId: s.locationId,
              quantity: s.qty,
              unitPrice: new Prisma.Decimal(s.unitPrice),
              costPriceAtSale: new Prisma.Decimal(s.cost),
              discount: new Prisma.Decimal("0.00"),
              taxPercent: new Prisma.Decimal("18.00"),
              taxAmount,
              lineTotal: totalAmount,
            },
          ],
        },
      },
    });

    await client.stockMovement.create({
      data: {
        productId: prod.id,
        movementType: MovementType.SALE_OUT,
        quantity: s.qty,
        quantityDelta: -s.qty,
        unitCost: new Prisma.Decimal(s.cost),
        sourceLocationId: s.locationId,
        referenceType: "SALE",
        referenceId: sale.id,
        referenceNumber: sale.salesNumber,
        saleId: sale.id,
        notes: `Sale ${sale.salesNumber}`,
        performedById: employee.id,
        createdAt: s.saleDate,
      },
    });

    await client.inventory.update({
      where: {
        productId_locationId: {
          productId: prod.id,
          locationId: s.locationId,
        },
      },
      data: { quantity: { decrement: s.qty } },
    });
    await client.product.update({
      where: { id: prod.id },
      data: { totalQuantity: { decrement: s.qty } },
    });
  }

  // 9. Initial Audit Log
  await client.auditLog.create({
    data: {
      userId: admin.id,
      action: "SYSTEM_SEEDED",
      entityType: "System",
      details: { message: "Seeded initial automobile spare parts inventory data" },
    },
  });

  return { admin, manager, employee };
}

if (require.main === module) {
  seedDatabase()
    .then(() => {
      console.log("Database seeded successfully.");
    })
    .catch((err) => {
      console.error("Failed to seed database:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
