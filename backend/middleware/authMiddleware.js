
const jwt = require('jsonwebtoken');

// Verify JWT Token
const verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            message: 'Access denied. Token required.'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        req.user = decoded;
        next();

    } catch (error) {
        return res.status(401).json({
            message: 'Invalid or expired token.'
        });
    }
};

// Check User Role
const allowRoles = (...allowedRoles) => {
    return (req, res, next) => {

        if (!req.user ||
            !allowedRoles.includes(req.user.user_role)) {
            return res.status(403).json({
                message: 'Access forbidden.'
            });
        }

        next();
    };
};

module.exports = {
    verifyToken,
    allowRoles
};
