#!/usr/bin/env python3
"""
مختبر runtime compatibility graph.
يختبر الـ resolveCompatibilityGraph و validatePair بشكل مباشر من قاعدة البيانات.
"""

import sqlite3
import json
import os
from pathlib import Path

# متغيرات الإعدادات
DB_PATH = Path('data/daman-pos.db')
THRESHOLD_DEFAULT = 0.7

def connect_db():
    """اتصل بقاعدة البيانات"""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def get_products(conn):
    """احصل على جميع المنتجات"""
    cur = conn.cursor()
    cur.execute('SELECT id, name, sku FROM products WHERE is_active = 1 LIMIT 10')
    return [dict(row) for row in cur.fetchall()]

def get_compatibility_profiles(conn, product_id):
    """احصل على ملفات التوافق المرتبطة بالمنتج"""
    cur = conn.cursor()
    cur.execute('''
        SELECT
            cp.id, cp.name, cp.type, cp.fit_precision,
            cp.confidence_score, ppl.relation_type
        FROM product_profile_links ppl
        JOIN compatibility_profiles cp ON cp.id = ppl.compatibility_profile_id
        WHERE ppl.product_id = ? AND cp.status = 'active'
    ''', (product_id,))
    return [dict(row) for row in cur.fetchall()]

def get_direct_rules(conn, product_id):
    """احصل على قواعد التوافق المباشرة"""
    cur = conn.cursor()
    cur.execute('''
        SELECT
            CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END as other_product_id,
            p.name, p.sku,
            r.relation_type, r.confidence_score, r.reason
        FROM product_compatibility_rules r
        JOIN products p ON p.id = CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END
        WHERE r.status = 'active' AND (r.source_product_id = ? OR r.target_product_id = ?)
    ''', (product_id, product_id, product_id, product_id))
    return [dict(row) for row in cur.fetchall()]

def get_incompatible_rules(conn, product_id):
    """احصل على قواعد عدم التوافق فقط"""
    cur = conn.cursor()
    cur.execute('''
        SELECT
            CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END as other_product_id,
            p.name, p.sku,
            r.confidence_score, r.reason
        FROM product_compatibility_rules r
        JOIN products p ON p.id = CASE WHEN r.source_product_id = ? THEN r.target_product_id ELSE r.source_product_id END
        WHERE r.status = 'active'
            AND r.relation_type = 'incompatible'
            AND (r.source_product_id = ? OR r.target_product_id = ?)
    ''', (product_id, product_id, product_id, product_id))
    return [dict(row) for row in cur.fetchall()]

def calculate_confidence(base_score, fit_precision_map=None):
    """احسب درجة الثقة النهائية"""
    if fit_precision_map is None:
        fit_precision_map = {
            'exact_fit': 1.0,
            'verified_shared_fit': 0.9,
            'soft_fit': 0.6,
            'risky_fit': 0.3,
            None: 0.5
        }
    
    precision_boost = fit_precision_map.get('verified_shared_fit', 0.5)
    return min(1.0, (float(base_score or 0.5) + precision_boost) / 2)

def resolve_graph(conn, product_id, threshold=THRESHOLD_DEFAULT):
    """محاكاة resolveCompatibilityGraph"""
    print(f"\n📊 حل Compatibility Graph للمنتج: {product_id}")
    print("=" * 80)
    
    profiles = get_compatibility_profiles(conn, product_id)
    direct_rules = get_direct_rules(conn, product_id)
    incompatible_rules = get_incompatible_rules(conn, product_id)
    
    print(f"✅ ملفات التوافق: {len(profiles)}")
    for p in profiles:
        print(f"  - {p['name']} ({p['type']}) | ثقة: {p['confidence_score']:.2f} | دقة: {p['fit_precision']}")
    
    print(f"\n✅ قواعس التوافق المباشرة: {len(direct_rules)}")
    for r in direct_rules:
        conf = calculate_confidence(r['confidence_score'])
        status = "🚫 يمنع" if r['relation_type'] == 'incompatible' else f"✔ {r['relation_type']}"
        below_threshold = "⚠️ منخفضة الثقة" if conf < threshold else ""
        print(f"  - {r['name']} ({r['sku']}) | {status} | ثقة: {conf:.2f} {below_threshold}")
    
    print(f"\n🚫 قواعد عدم التوافق: {len(incompatible_rules)}")
    for r in incompatible_rules:
        conf = calculate_confidence(r['confidence_score'])
        print(f"  - {r['name']} ({r['sku']}) | ثقة: {conf:.2f} | السبب: {r['reason'] or 'بدون سبب'}")
    
    warnings = []
    
    if not profiles and not direct_rules and not incompatible_rules:
        warnings.append("⚠️ لا توجد بيانات توافق لهذا المنتج")
    
    for r in direct_rules:
        conf = calculate_confidence(r['confidence_score'])
        if conf < threshold and r['relation_type'] != 'incompatible':
            warnings.append(f"⚠️ اقتراح منخفض الثقة: {r['name']} ({conf:.2f})")
    
    if warnings:
        print(f"\n⚠️ التحذيرات ({len(warnings)}):")
        for w in warnings:
            print(f"  {w}")
    
    return {
        'product_id': product_id,
        'profiles': len(profiles),
        'direct_rules': len(direct_rules),
        'incompatible_rules': len(incompatible_rules),
        'warnings': warnings,
        'threshold': threshold
    }

def validate_pair(conn, source_id, target_id):
    """محاكاة validateCompatibility"""
    print(f"\n🔍 فحص التوافق: {source_id} <-> {target_id}")
    print("=" * 80)
    
    if source_id == target_id:
        print("❌ نفس المنتج - يمنع بشكل مطلق")
        return {'compatible': False, 'reason': 'Same product'}
    
    # افحص القواعس المباشرة
    cur = conn.cursor()
    cur.execute('''
        SELECT relation_type, confidence_score, reason
        FROM product_compatibility_rules
        WHERE status = 'active'
            AND (
                (source_product_id = ? AND target_product_id = ?)
                OR (source_product_id = ? AND target_product_id = ?)
            )
        ORDER BY
            CASE relation_type
                WHEN 'incompatible' THEN 0
                WHEN 'required' THEN 1
                WHEN 'recommended' THEN 2
                WHEN 'compatible' THEN 3
                ELSE 10
            END,
            confidence_score DESC
    ''', (source_id, target_id, target_id, source_id))
    
    direct_rule = cur.fetchone()
    if direct_rule:
        direct_rule = dict(direct_rule)
        conf = calculate_confidence(direct_rule['confidence_score'])
        is_compatible = direct_rule['relation_type'] != 'incompatible'
        symbol = "✔️ متوافق" if is_compatible else "🚫 متعارض"
        print(f"{symbol} | قاعدة مباشرة: {direct_rule['relation_type']}")
        print(f"   ثقة: {conf:.2f} | السبب: {direct_rule['reason'] or 'بدون سبب'}")
        return {
            'compatible': is_compatible,
            'relation_type': direct_rule['relation_type'],
            'confidence': conf,
            'source': 'direct_rule',
            'reason': direct_rule['reason']
        }
    
    # افحص الملفات المشتركة
    cur.execute('''
        SELECT
            cp.name,
            source.relation_type as source_relation,
            target.relation_type as target_relation,
            MIN(source.confidence_score, target.confidence_score, cp.confidence_score) as confidence_score
        FROM product_profile_links source
        JOIN product_profile_links target ON target.compatibility_profile_id = source.compatibility_profile_id
        JOIN compatibility_profiles cp ON cp.id = source.compatibility_profile_id AND cp.status = 'active'
        WHERE source.product_id = ? AND target.product_id = ?
        ORDER BY confidence_score DESC
        LIMIT 1
    ''', (source_id, target_id))
    
    profile = cur.fetchone()
    if profile:
        profile = dict(profile)
        conf = calculate_confidence(profile['confidence_score'])
        is_incompatible = profile['source_relation'] == 'incompatible' or profile['target_relation'] == 'incompatible'
        if is_incompatible:
            print(f"🚫 ملف مشترك يمنع: {profile['name']}")
            print(f"   ثقة: {conf:.2f}")
            return {
                'compatible': False,
                'relation_type': 'incompatible',
                'confidence': conf,
                'source': 'shared_profile',
                'profile': profile['name']
            }
        else:
            print(f"✔️ ملف مشترك: {profile['name']}")
            print(f"   ثقة: {conf:.2f}")
            return {
                'compatible': True,
                'relation_type': profile['target_relation'],
                'confidence': conf,
                'source': 'shared_profile',
                'profile': profile['name']
            }
    
    print("❓ بدون ملف مشترك أو قاعدة مباشرة")
    return {
        'compatible': False,
        'reason': 'No direct rule or shared profile',
        'source': 'fallback'
    }

def main():
    """البرنامج الرئيسي"""
    conn = connect_db()
    
    print("\n" + "=" * 80)
    print("🧪 اختبار Phase 3: Compatibility Runtime Graph")
    print("=" * 80)
    
    try:
        products = get_products(conn)
        print(f"\n📦 وجدت {len(products)} منتج(ات)")
        
        if len(products) < 2:
            print("⚠️ يحتاج على الأقل منتجين للاختبار")
            return
        
        # اختبر الـ Graph Resolver
        print("\n\n" + "=" * 80)
        print("TEST 1: resolveCompatibilityGraph")
        print("=" * 80)
        for product in products[:3]:
            result = resolve_graph(conn, product['id'], threshold=0.7)
            print(f"\n   النتيجة: {result['profiles']} ملف + {result['direct_rules']} قاعدة + {result['incompatible_rules']} منع")
            if result['warnings']:
                print(f"   ⚠️ {len(result['warnings'])} تحذيرات")
        
        # اختبر الـ Pair Validation
        print("\n\n" + "=" * 80)
        print("TEST 2: validateCompatibility (Pair Validation)")
        print("=" * 80)
        
        if len(products) >= 2:
            product1 = products[0]
            product2 = products[1]
            validate_pair(conn, product1['id'], product2['id'])
        
        print("\n\n" + "=" * 80)
        print("✅ اختبار العملية اكتمل بنجاح!")
        print("=" * 80)
        
    finally:
        conn.close()

if __name__ == '__main__':
    main()
