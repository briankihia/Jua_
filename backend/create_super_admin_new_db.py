import sys
import os
from datetime import datetime, timezone, timedelta

# Add backend directory to sys.path
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from sqlmodel import Session, select
from app.db import engine, init_db
from app.models import Workspace, User
from app.auth import hash_password

def create_super_admin():
    print("Initializing database...")
    init_db()
    
    with Session(engine) as session:
        # Check if Jua workspace exists
        jua = session.exec(select(Workspace).where(Workspace.name == "Jua")).first()
        if not jua:
            print("Creating Jua workspace...")
            # Start billing cycle from now
            now = datetime.now(timezone.utc)
            jua = Workspace(
                name="Jua",
                tier="scale",  # Give super admin the scale tier
                monthly_query_limit=10000,
                max_users=75,
                billing_cycle_start=now,
                billing_cycle_end=now + timedelta(days=30),
            )
            session.add(jua)
            session.commit()
            session.refresh(jua)
            print(f"Jua workspace created with ID {jua.id}")
            
        # Check if super admin already exists
        existing = session.exec(select(User).where(User.email == "superadmin@jua.co")).first()
        if existing:
            print("Super Admin already exists:")
            print("Email: superadmin@jua.co")
            print("Password: superadmin1234")
            return
            
        # Create super admin user
        pw_hash = hash_password("superadmin1234")
        admin = User(
            workspace_id=jua.id,
            name="Super Admin",
            email="superadmin@jua.co",
            password_hash=pw_hash,
            role="super_admin",
            status="active"
        )
        session.add(admin)
        session.commit()
        session.refresh(admin)
        
        print("\n=== SUPER ADMIN SUCCESSFULLY CREATED ===")
        print("Email: superadmin@jua.co")
        print("Password: superadmin1234")
        print("=========================================\n")

if __name__ == "__main__":
    create_super_admin()
