"""Alembic environment. Works only on the configured schema and never touches tables it does not own."""
from logging.config import fileConfig

from sqlalchemy import inspect

from alembic import context
from app import models  # noqa: F401
from app.core.config import get_settings
from app.core.db import Base, get_engine

config = context.config
if config.config_file_name:
    fileConfig(config.config_file_name, disable_existing_loggers=False)
target_metadata = Base.metadata


def only_ours(obj, name, type_, reflected, compare_to):
    """Ignore other tables already in the schema, so autogenerate can never propose dropping them."""
    return not (type_ == "table" and reflected and compare_to is None)


def run_offline() -> None:
    context.configure(url=get_settings().database_url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    # Tests and tools can hand in their own connection.
    given = config.attributes.get("connection")
    with (given or get_engine().connect()) as connection:
        existing = set(inspect(connection).get_table_names())
        clash = existing & set(target_metadata.tables)
        if clash and "alembic_version" not in existing:
            raise SystemExit(
                "Stopped: these tables already exist and were not created by this app: "
                + ", ".join(sorted(clash))
                + ". Nothing was changed."
            )
        connection.rollback()
        context.configure(
            connection=connection, target_metadata=target_metadata, include_object=only_ours, compare_type=True
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_offline()
else:
    run_online()
