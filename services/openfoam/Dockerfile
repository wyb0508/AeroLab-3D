FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openfoam python3-flask python3-numpy python3-vtk9 python3-waitress && rm -rf /var/lib/apt/lists/*
ENV WM_PROJECT_DIR=/usr/share/openfoam OPENFOAM=/usr/share/openfoam FOAM_ETC=/usr/share/openfoam/etc PYTHONUNBUFFERED=1
WORKDIR /opt/aerolab
RUN useradd --uid 10001 --create-home aerolab && mkdir /data && chown aerolab /data
COPY . .
USER aerolab
VOLUME /data
EXPOSE 8042
CMD ["/usr/bin/python3", "server.py"]
