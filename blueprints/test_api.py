"""Test API Blueprint"""

from flask import Blueprint, jsonify

test_bp = Blueprint("test_api", __name__, url_prefix="/api/v1/test")


@test_bp.route("/hello", methods=["GET"])
def hello():
    """Test endpoint"""
    return jsonify({
        "status": "success",
        "message": "Hello from test API!"
    })
