const { imageUploadUtil } = require("../../helpers/cloudinary");
const Product = require("../../models/products");

const parseSafeNumber = (value, fallback = 0) => {
  if (value === undefined || value === null || value === "" || value === "null" || value === "undefined") {
    return fallback;
  }
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, num) : fallback;
};

const sanitizeColors = (colors) => {
  if (!Array.isArray(colors)) return [];
  return colors
    .filter((c) => c && typeof c.name === "string" && c.name.trim())
    .map((c) => ({
      name: c.name.trim(),
      hex: typeof c.hex === "string" && c.hex.trim() ? c.hex.trim() : "#111344",
    }));
};

const sanitizeStorageVariants = (variants) => {
  if (!Array.isArray(variants)) return [];
  return variants
    .filter((v) => v && typeof v.size === "string" && v.size.trim())
    .map((v) => ({
      size: v.size.trim(),
      price: parseSafeNumber(v.price, 0),
      salePrice: parseSafeNumber(v.salePrice, 0),
      stock: parseSafeNumber(v.stock, 0),
      isBase: Boolean(v.isBase),
    }));
};

const sanitizeLaptopVariants = (variants) => {
  if (!Array.isArray(variants)) return [];
  return variants
    .filter(
      (v) =>
        v &&
        typeof v.ram === "string" &&
        v.ram.trim() &&
        typeof v.storage === "string" &&
        v.storage.trim()
    )
    .map((v) => ({
      ram: v.ram.trim(),
      storage: v.storage.trim(),
      price: parseSafeNumber(v.price, 0),
      salePrice: parseSafeNumber(v.salePrice, 0),
      stock: parseSafeNumber(v.stock, 0),
      isBase: Boolean(v.isBase),
    }));
};

const handleImageUpload = async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: "No image file provided",
      });
    }

    const b64 = Buffer.from(req.file.buffer).toString("base64");
    const url = "data:" + req.file.mimetype + ";base64," + b64;
    const result = await imageUploadUtil(url);

    res.status(200).json({
      success: true,
      message: "Image uploaded successfully",
      result: {
        ...result,
        url: result.secure_url || result.url,
      },
    });
  } catch (error) {
    console.error("Image upload error:", error);
    res.status(500).json({
      success: false,
      message: "An error occurred while uploading the image",
    });
  }
};

const addProduct = async (req, res) => {
  try {
    const {
      image,
      images,
      title,
      description,
      category,
      brand,
      price,
      salePrice,
      totalStock,
      averageReview,
      condition,
      colors,
      storageVariants,
      laptopVariants,
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({
        success: false,
        message: "Product title is required",
      });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({
        success: false,
        message: "Product category is required",
      });
    }
    if (!brand || !String(brand).trim()) {
      return res.status(400).json({
        success: false,
        message: "Product brand is required",
      });
    }

    const parsedPrice = parseSafeNumber(price, 0);
    const parsedSalePrice = parseSafeNumber(salePrice, 0);
    if (parsedPrice <= 0) {
      return res.status(400).json({
        success: false,
        message: "Product price must be greater than ₦0",
      });
    }
    if (parsedSalePrice > 0 && parsedSalePrice > parsedPrice) {
      return res.status(400).json({
        success: false,
        message: "Sale price cannot be higher than the regular price",
      });
    }

    const imgArray =
      Array.isArray(images) && images.length > 0
        ? images.filter(Boolean).slice(0, 3)
        : image
        ? [image]
        : [];
    const primaryImage = imgArray[0] || image || "";

    if (!primaryImage) {
      return res.status(400).json({
        success: false,
        message: "Please upload at least one product image",
      });
    }

    const validConditions = ["Brand New", "UK-Used", "Premium Used"];
    const resolvedCondition = validConditions.includes(String(condition || "").trim())
      ? String(condition).trim()
      : "Brand New";

    const newlyCreatedProduct = new Product({
      image: primaryImage,
      images: imgArray,
      title: String(title).trim(),
      description: typeof description === "string" ? description : "",
      category: typeof category === "string" ? category.trim() : "",
      brand: typeof brand === "string" ? brand.trim() : "",
      price: parseSafeNumber(price, 0),
      salePrice: parseSafeNumber(salePrice, 0),
      totalStock: parseSafeNumber(totalStock, 0),
      averageReview: parseSafeNumber(averageReview, 0),
      condition: resolvedCondition,
      colors: sanitizeColors(colors),
      storageVariants: sanitizeStorageVariants(storageVariants),
      laptopVariants: sanitizeLaptopVariants(laptopVariants),
    });

    await newlyCreatedProduct.save();
    res.status(201).json({
      success: true,
      data: newlyCreatedProduct,
    });
  } catch (e) {
    console.error("Add product error:", e);
    res.status(500).json({
      success: false,
      message: e.message || "Error occurred while creating product",
    });
  }
};

const editProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      image,
      images,
      title,
      description,
      category,
      brand,
      price,
      salePrice,
      totalStock,
      averageReview,
      condition,
      colors,
      storageVariants,
      laptopVariants,
    } = req.body;

    let findProduct = await Product.findById(id);
    if (!findProduct) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    if (title !== undefined && String(title).trim()) {
      findProduct.title = String(title).trim();
    }
    if (description !== undefined) {
      findProduct.description = typeof description === "string" ? description : "";
    }
    if (category !== undefined && String(category).trim()) {
      findProduct.category = String(category).trim();
    }
    if (brand !== undefined && String(brand).trim()) {
      findProduct.brand = String(brand).trim();
    }
    if (price !== undefined) {
      const nextPrice = parseSafeNumber(price, 0);
      if (nextPrice <= 0) {
        return res.status(400).json({
          success: false,
          message: "Product price must be greater than ₦0",
        });
      }
      findProduct.price = nextPrice;
    }
    if (salePrice !== undefined) {
      const nextSalePrice = parseSafeNumber(salePrice, 0);
      if (nextSalePrice > 0 && nextSalePrice > findProduct.price) {
        return res.status(400).json({
          success: false,
          message: "Sale price cannot be higher than the regular price",
        });
      }
      findProduct.salePrice = nextSalePrice;
    }
    if (totalStock !== undefined) {
      findProduct.totalStock = parseSafeNumber(totalStock, 0);
    }

    if (Array.isArray(images)) {
      const cleanedImages = images.filter(Boolean).slice(0, 3);
      if (cleanedImages.length > 0) {
        findProduct.images = cleanedImages;
        findProduct.image = cleanedImages[0];
      } else if (image) {
        findProduct.image = image;
        findProduct.images = [image];
      }
    } else if (image) {
      findProduct.image = image;
      if (!findProduct.images || findProduct.images.length === 0) {
        findProduct.images = [image];
      }
    }

    if (averageReview !== undefined) {
      findProduct.averageReview = parseSafeNumber(averageReview, findProduct.averageReview || 0);
    }
    if (condition !== undefined && String(condition).trim()) {
      const validConditions = ["Brand New", "UK-Used", "Premium Used"];
      if (validConditions.includes(String(condition).trim())) {
        findProduct.condition = String(condition).trim();
      }
    }

    if (colors !== undefined) {
      findProduct.colors = sanitizeColors(colors);
    }
    if (storageVariants !== undefined) {
      findProduct.storageVariants = sanitizeStorageVariants(storageVariants);
    }
    if (laptopVariants !== undefined) {
      findProduct.laptopVariants = sanitizeLaptopVariants(laptopVariants);
    }

    await findProduct.save();
    res.status(200).json({
      success: true,
      data: findProduct,
    });
  } catch (e) {
    console.error("Edit product error:", e);
    res.status(500).json({
      success: false,
      message: e.message || "Error occurred while updating product",
    });
  }
};

const fetchAllProducts = async (req, res) => {
  try {
    const listOfProducts = await Product.find({}).sort({ createdAt: -1 }).lean();
    res.status(200).json({
      success: true,
      data: listOfProducts,
    });
  } catch (e) {
    console.error("Fetch all products error:", e);
    res.status(500).json({
      success: false,
      message: "Error occurred while fetching products",
    });
  }
};

const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const product = await Product.findByIdAndDelete(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Product deleted successfully",
    });
  } catch (e) {
    console.error("Delete product error:", e);
    res.status(500).json({
      success: false,
      message: "Error occurred while deleting product",
    });
  }
};

module.exports = {
  handleImageUpload,
  addProduct,
  editProduct,
  fetchAllProducts,
  deleteProduct,
};
