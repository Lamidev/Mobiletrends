const Product = require("../../models/products");

const escapeHtml = (str) =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const getProductShareLink = async (req, res) => {
  try {
    const { productId } = req.params;
    const product = await Product.findById(productId).lean();

    if (!product) {
      return res.status(404).send("Product not found");
    }

    let frontendBaseUrl =
      process.env.FRONTEND_URL ||
      process.env.CLIENT_URL ||
      "https://mobiletrends.ng";

    if (frontendBaseUrl.endsWith("/")) {
      frontendBaseUrl = frontendBaseUrl.slice(0, -1);
    }

    const safeProductId = encodeURIComponent(String(product._id));
    const targetUrl = `${frontendBaseUrl}/shop/product/${safeProductId}`;

    const safeTargetUrlHtml = escapeHtml(targetUrl);
    const safeImageUrl = escapeHtml(product.image || `${frontendBaseUrl}/logo.jpg`);
    const safeTitle = escapeHtml(product.title || "Mobiletrends Gadget");
    const rawDescription = product.description
      ? product.description.substring(0, 150) + "..."
      : "Check out this product on Mobiletrends";
    const safeDescription = escapeHtml(rawDescription);
    const price = Number(product.salePrice > 0 ? product.salePrice : product.price) || 0;
    const formattedPrice = escapeHtml(price.toLocaleString("en-NG"));

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${safeTitle} | Mobiletrends</title>
    <meta http-equiv="refresh" content="0;url=${safeTargetUrlHtml}">
    <meta property="og:title" content="${safeTitle}">
    <meta property="og:description" content="Price: ₦${formattedPrice} - ${safeDescription}">
    <meta property="og:image" content="${safeImageUrl}">
    <meta property="og:url" content="${safeTargetUrlHtml}">
    <meta property="og:type" content="product">
    <meta property="og:site_name" content="Mobiletrends">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${safeTitle}">
    <meta name="twitter:description" content="Price: ₦${formattedPrice} - ${safeDescription}">
    <meta name="twitter:image" content="${safeImageUrl}">
    <style>
        body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #fafaf8; }
        .redirect-msg { text-align: center; color: #20231e; }
        .loader { border: 4px solid #e5e7eb; border-top: 4px solid #111344; border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin: 20px auto; }
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    </style>
</head>
<body>
    <div class="redirect-msg">
        <div class="loader"></div>
        <p>Redirecting you to Mobiletrends...</p>
        <p><a href="${safeTargetUrlHtml}">Click here if you are not redirected</a></p>
    </div>
    <script>
        window.location.href = ${JSON.stringify(targetUrl)};
    </script>
</body>
</html>
    `;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
  } catch (error) {
    console.error("Error generating share link:", error);
    res.status(500).send("An error occurred");
  }
};

module.exports = { getProductShareLink };
