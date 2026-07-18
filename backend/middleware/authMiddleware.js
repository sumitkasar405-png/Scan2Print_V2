const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getCenterForUser } = require('../services/centerService');


// ================= AUTH MIDDLEWARE =================

const authMiddleware = async (
  req,
  res,
  next
) => {

  try {

    // ================= GET AUTH HEADER =================

    const authorizationHeader =
      req.headers.authorization;


    // ================= CHECK AUTH HEADER =================

    if (
      !authorizationHeader ||
      !authorizationHeader.startsWith('Bearer ')
    ) {

      return res.status(401).json({

        success: false,

        message:
          'Not authorized. Token is required'

      });

    }


    // ================= GET TOKEN =================

    const token =
      authorizationHeader
        .split(' ')[1]
        .trim();


    if (!token) {

      return res.status(401).json({

        success: false,

        message:
          'Not authorized. Token is required'

      });

    }


    // ================= CHECK JWT SECRET =================

    if (!process.env.JWT_SECRET) {

      console.error(
        'JWT_SECRET is missing from .env'
      );


      return res.status(500).json({

        success: false,

        message:
          'JWT configuration error'

      });

    }


    // ================= VERIFY TOKEN =================

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    if (decoded.type !== 'access') {
      return res.status(401).json({ success: false, message: 'Not authorized. Invalid token type' });
    }


    // ================= FIND LOGGED-IN USER =================

    const user = await User
      .findById(decoded.sub || decoded.userId)
      .select('-password');


    // ================= CHECK USER =================

    if (!user || user.active === false) {

      return res.status(401).json({

        success: false,

        message:
          'Not authorized. User not found'

      });

    }


    // ================= ATTACH USER TO REQUEST =================

    req.user = user;
    req.center = await getCenterForUser(user);

    if (!req.center || req.center.status !== 'active') {
      return res.status(403).json({ success: false, message: 'This print center is not active' });
    }


    // ================= CONTINUE =================

    next();

  } catch (error) {

    console.error(
      'Authentication error:',
      error.message
    );


    return res.status(401).json({

      success: false,

      message:
        'Not authorized. Invalid or expired token'

    });

  }

};


// ================= EXPORT MIDDLEWARE =================

module.exports = authMiddleware;
