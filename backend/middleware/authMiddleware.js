
const jwt = require('jsonwebtoken');

// =====================================
// VERIFY JWT TOKEN
// =====================================
const verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Access denied. Please sign in.'
        });
    }

    const token = authHeader.split(' ')[1];

    if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is missing');

        return res.status(500).json({
            success: false,
            message: 'Server authentication configuration error.'
        });
    }

    try {
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        if (!decoded.user_id) {
            return res.status(401).json({
                success: false,
                message: 'Invalid user token.'
            });
        }

        req.user = decoded;

        next();

    } catch (error) {
        console.error('JWT ERROR:', error.message);

        return res.status(401).json({
            success: false,
            message: 'Invalid or expired token. Please sign in again.'
        });
    }
};

// =====================================
// CHECK USER ROLE
// =====================================
const allowRoles = (...allowedRoles) => {
    return (req, res, next) => {

        const userRole = String(
            req.user?.user_role || req.user?.role || ''
        ).trim().toLowerCase();

        const permittedRoles = allowedRoles.map(
            role => String(role).trim().toLowerCase()
        );

        if (!userRole || !permittedRoles.includes(userRole)) {
            return res.status(403).json({
                success: false,
                message: 'Access forbidden. Admin permission required.'
            });
        }

        next();
    };
};

module.exports = {
    verifyToken,
    allowRoles
};
