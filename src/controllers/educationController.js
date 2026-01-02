/**
 * Education Controller
 * Handles educational content operations
 */

import { v4 as uuidv4 } from 'uuid';
import { validationResult } from 'express-validator';
import db from '../config/database.js';
import { getPagination, formatPaginationResponse, generateSlug } from '../utils/helpers.js';
import { validationErrorHandler } from '../middleware/errorHandler.js';

/**
 * Get all education articles
 * GET /api/education
 */
export const getEducation = (req, res) => {
  try {
    const { category, featured, search, page = 1, limit = 10 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = 'SELECT * FROM education WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM education WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND category = ?';
      countQuery += ' AND category = ?';
      params.push(category);
    }

    if (featured === 'true') {
      query += ' AND is_featured = 1';
      countQuery += ' AND is_featured = 1';
    }

    if (search) {
      query += ' AND (title LIKE ? OR excerpt LIKE ? OR content LIKE ?)';
      countQuery += ' AND (title LIKE ? OR excerpt LIKE ? OR content LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    const { total } = db.prepare(countQuery).get(...params);

    query += ' ORDER BY is_featured DESC, created_at DESC LIMIT ? OFFSET ?';
    const articles = db.prepare(query).all(...params, limitNum, offset);

    res.json({
      success: true,
      ...formatPaginationResponse(articles, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get education error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil artikel edukasi'
    });
  }
};

/**
 * Get education article by ID or slug
 * GET /api/education/:idOrSlug
 */
export const getEducationByIdOrSlug = (req, res) => {
  try {
    const { idOrSlug } = req.params;

    let article = db.prepare('SELECT * FROM education WHERE id = ?').get(idOrSlug);
    
    if (!article) {
      article = db.prepare('SELECT * FROM education WHERE slug = ?').get(idOrSlug);
    }

    if (!article) {
      return res.status(404).json({
        success: false,
        message: 'Artikel tidak ditemukan'
      });
    }

    // Increment view count
    db.prepare('UPDATE education SET views = views + 1 WHERE id = ?').run(article.id);

    // Get related articles (same category)
    const relatedArticles = db.prepare(`
      SELECT id, title, slug, excerpt, image, read_time, created_at
      FROM education
      WHERE category = ? AND id != ?
      ORDER BY created_at DESC
      LIMIT 3
    `).all(article.category, article.id);

    res.json({
      success: true,
      data: {
        ...article,
        views: article.views + 1,
        relatedArticles
      }
    });
  } catch (error) {
    console.error('Get education article error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil artikel'
    });
  }
};

/**
 * Create education article (Admin only)
 * POST /api/education
 */
export const createEducation = (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: validationErrorHandler(errors)
      });
    }

    // Handle both camelCase and snake_case field names
    const { 
      title, 
      category, 
      excerpt, 
      content, 
      image, 
      author,
      readTime, read_time,
      isFeatured, is_featured 
    } = req.body;

    const finalReadTime = readTime || read_time || 5;
    const finalIsFeatured = isFeatured !== undefined ? isFeatured : (is_featured !== undefined ? is_featured : false);

    const id = uuidv4();
    let slug = generateSlug(title);

    // Check if slug exists, append number if needed
    let slugExists = db.prepare('SELECT id FROM education WHERE slug = ?').get(slug);
    let counter = 1;
    while (slugExists) {
      slug = `${generateSlug(title)}-${counter}`;
      slugExists = db.prepare('SELECT id FROM education WHERE slug = ?').get(slug);
      counter++;
    }

    db.prepare(`
      INSERT INTO education (id, title, slug, category, excerpt, content, image, author, read_time, is_featured)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, 
      title, 
      slug, 
      category || 'Umum', 
      excerpt || '', 
      content || '', 
      image || null, 
      author || 'Tim SI-DIROK', 
      finalReadTime, 
      finalIsFeatured ? 1 : 0
    );

    const article = db.prepare('SELECT * FROM education WHERE id = ?').get(id);

    res.status(201).json({
      success: true,
      message: 'Artikel berhasil ditambahkan',
      data: article
    });
  } catch (error) {
    console.error('Create education error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menambahkan artikel'
    });
  }
};

/**
 * Update education article (Admin only)
 * PUT /api/education/:id
 */
export const updateEducation = (req, res) => {
  try {
    const { id } = req.params;
    
    // Handle both camelCase and snake_case field names
    const { 
      title, 
      category, 
      excerpt, 
      content, 
      image, 
      author,
      readTime, read_time,
      isFeatured, is_featured 
    } = req.body;

    const finalReadTime = readTime !== undefined ? readTime : read_time;
    const finalIsFeatured = isFeatured !== undefined ? isFeatured : is_featured;

    const existing = db.prepare('SELECT id FROM education WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Artikel tidak ditemukan'
      });
    }

    // Generate new slug if title changed
    let slug = null;
    if (title) {
      slug = generateSlug(title);
      const slugConflict = db.prepare('SELECT id FROM education WHERE slug = ? AND id != ?').get(slug, id);
      if (slugConflict) {
        slug = `${slug}-${Date.now()}`;
      }
    }

    db.prepare(`
      UPDATE education 
      SET title = COALESCE(?, title),
          slug = COALESCE(?, slug),
          category = COALESCE(?, category),
          excerpt = COALESCE(?, excerpt),
          content = COALESCE(?, content),
          image = COALESCE(?, image),
          author = COALESCE(?, author),
          read_time = COALESCE(?, read_time),
          is_featured = COALESCE(?, is_featured),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      title || null, 
      slug, 
      category || null, 
      excerpt || null, 
      content || null, 
      image || null, 
      author || null, 
      finalReadTime !== undefined ? finalReadTime : null, 
      finalIsFeatured !== undefined ? (finalIsFeatured ? 1 : 0) : null, 
      id
    );

    const article = db.prepare('SELECT * FROM education WHERE id = ?').get(id);

    res.json({
      success: true,
      message: 'Artikel berhasil diperbarui',
      data: article
    });
  } catch (error) {
    console.error('Update education error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memperbarui artikel'
    });
  }
};

/**
 * Delete education article (Admin only)
 * DELETE /api/education/:id
 */
export const deleteEducation = (req, res) => {
  try {
    const { id } = req.params;

    const existing = db.prepare('SELECT id FROM education WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Artikel tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM education WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Artikel berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete education error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus artikel'
    });
  }
};

/**
 * Get education categories
 * GET /api/education/categories
 */
export const getCategories = (req, res) => {
  try {
    const categories = db.prepare(`
      SELECT category, COUNT(*) as count
      FROM education
      GROUP BY category
      ORDER BY count DESC
    `).all();

    res.json({
      success: true,
      data: categories
    });
  } catch (error) {
    console.error('Get categories error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan'
    });
  }
};

export default {
  getEducation,
  getEducationByIdOrSlug,
  createEducation,
  updateEducation,
  deleteEducation,
  getCategories
};